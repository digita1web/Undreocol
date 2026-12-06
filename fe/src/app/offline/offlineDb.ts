/**
 * Minimal IndexedDB wrapper for the reader's offline work (no dependencies).
 *
 * Stores:
 *  - cache: last downloaded route (customers, dashboard, profile) per user.
 *  - queue: readings taken on the phone that the server has not confirmed.
 *  - photos: meter photo of each reading (same clientUuid), kept until the
 *    server stores it (uploaded after the reading is confirmed).
 *  - consents: data-protection authorizations (with signature) taken in the
 *    field, kept until the server confirms them (created/duplicate).
 *  - shares: receipts the reader sent by WhatsApp or email (the record only;
 *    the message itself leaves through WhatsApp / the mail app).
 *
 * Data here survives logout and app restarts on purpose: a reading is only
 * removed after the server confirms it (see syncEngine.ts).
 */

const DB_NAME = 'undreocol-offline'
const DB_VERSION = 5

export type QueueStatus = 'pending' | 'conflict' | 'rejected'

export type QueuedReading = {
  attempts: number
  clientUuid: string
  createdAt: string
  currentMeter: number
  customerBackendId: number
  customerId: string
  customerName: string
  /** Server reading that won, when status is "conflict". */
  existing?: { currentMeter: number; previousMeter: number; recordedAt?: string | null }
  message?: string
  /** What the photo OCR suggested before the reader confirmed. */
  ocrConfidence?: number | null
  ocrValue?: number | null
  /** Username of the reader that owns this reading. */
  owner: string
  periodMonth: number
  periodYear: number
  previousMeter: number | null
  recordedAt: string
  status: QueueStatus
  updatedAt: string
}

export type QueuedPhoto = {
  attempts: number
  blob: Blob
  clientUuid: string
  createdAt: string
  /** Last upload error that is not "reading not on the server yet". */
  error?: string
  owner: string
}

export type ConsentMethod = 'signature' | 'verbal'

/** Autorización de datos personales tomada en campo (Ley 1581), aún no confirmada por el servidor. */
export type QueuedConsent = {
  acceptedAt: string
  attempts: number
  clientUuid: string
  createdAt: string
  customerBackendId: number
  customerId: string
  customerName: string
  email: string | null
  /** Last send error (shown to the reader); the item stays queued. */
  message?: string
  method: ConsentMethod
  owner: string
  phone: string | null
  /** PNG of the signature (method "signature"). */
  signature: Blob | null
  textVersion: string
  witnessName: string | null
}

export type ShareChannel = 'whatsapp' | 'email'

/** Recibo enviado por el lector, pendiente de registrar en la oficina. */
export type QueuedShare = {
  amount: number
  attempts: number
  channel: ShareChannel
  clientUuid: string
  createdAt: string
  customerBackendId: number
  customerId: string
  /** Last send error; after several server rejections the record is dropped. */
  message?: string
  owner: string
  period: string
  sharedAt: string
}

/** Suscriptor nuevo registrado en campo (con medidor, autorización y primera lectura), sin confirmar. */
export type QueuedRegistration = {
  attempts: number
  clientUuid: string
  consentUuid: string
  readingUuid: string
  createdAt: string
  owner: string
  message?: string
  name: string
  documentNumber: string
  phone: string
  email: string | null
  /** Manzana de la ruta; null si es una manzana nueva escrita por el lector. */
  rtId: number | null
  /** Manzana nueva (se crea en la oficina al sincronizar, dentro de la zona del lector). */
  newManzana?: string | null
  newBarrio?: string | null
  newZonaId?: number | null
  lote: string
  meterSerial: string
  meterManufacturedOn: string | null
  consentMethod: ConsentMethod
  witnessName: string | null
  textVersion: string
  acceptedAt: string
  signature: Blob | null
  currentMeter: number | null
  periodMonth: number | null
  periodYear: number | null
  photo: Blob | null
}

/** Serie asignada a un suscriptor que ya existía, sin confirmar. */
export type QueuedAssignment = {
  attempts: number
  clientUuid: string
  createdAt: string
  owner: string
  message?: string
  customerBackendId: number
  customerId: string
  meterSerial: string
  meterManufacturedOn: string | null
  replace: boolean
}

export type CachedEntry<T> = { key: string; savedAt: string; value: T }

let dbPromise: Promise<IDBDatabase> | null = null

export function isOfflineStorageAvailable() {
  return typeof indexedDB !== 'undefined'
}

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains('cache')) db.createObjectStore('cache', { keyPath: 'key' })
        if (!db.objectStoreNames.contains('queue')) {
          const queue = db.createObjectStore('queue', { keyPath: 'clientUuid' })
          queue.createIndex('owner', 'owner')
        }
        if (!db.objectStoreNames.contains('photos')) {
          const photos = db.createObjectStore('photos', { keyPath: 'clientUuid' })
          photos.createIndex('owner', 'owner')
        }
        if (!db.objectStoreNames.contains('consents')) {
          const consents = db.createObjectStore('consents', { keyPath: 'clientUuid' })
          consents.createIndex('owner', 'owner')
        }
        if (!db.objectStoreNames.contains('shares')) {
          const shares = db.createObjectStore('shares', { keyPath: 'clientUuid' })
          shares.createIndex('owner', 'owner')
        }
        for (const store of ['registrations', 'assignments']) {
          if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: 'clientUuid' }).createIndex('owner', 'owner')
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => { dbPromise = null; reject(request.error ?? new Error('No se pudo abrir el almacenamiento del celular.')) }
    })
  }

  return dbPromise
}

function run<T>(storeName: 'cache' | 'queue' | 'photos' | 'consents' | 'shares' | 'registrations' | 'assignments',mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return openDb().then((db) => new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(storeName, mode)
    const request = action(tx.objectStore(storeName))
    let result: T | undefined
    if (request) request.onsuccess = () => { result = request.result }
    tx.oncomplete = () => resolve(result)
    tx.onerror = () => reject(tx.error ?? new Error('Error del almacenamiento del celular.'))
    tx.onabort = () => reject(tx.error ?? new Error('Operación cancelada en el almacenamiento del celular.'))
  }))
}

export async function cachePut<T>(key: string, value: T) {
  await run('cache', 'readwrite', (store) => store.put({ key, savedAt: new Date().toISOString(), value } satisfies CachedEntry<T>))
}

export async function cacheGet<T>(key: string): Promise<CachedEntry<T> | undefined> {
  return await run<CachedEntry<T>>('cache', 'readonly', (store) => store.get(key) as IDBRequest<CachedEntry<T>>)
}

export async function queuePut(item: QueuedReading) {
  await run('queue', 'readwrite', (store) => store.put(item))
}

export async function queueDelete(clientUuid: string) {
  await run('queue', 'readwrite', (store) => store.delete(clientUuid))
}

export async function queueGet(clientUuid: string): Promise<QueuedReading | undefined> {
  return await run<QueuedReading>('queue', 'readonly', (store) => store.get(clientUuid) as IDBRequest<QueuedReading>)
}

export async function queueByOwner(owner: string): Promise<QueuedReading[]> {
  const items = await run<QueuedReading[]>('queue', 'readonly', (store) => store.index('owner').getAll(owner) as IDBRequest<QueuedReading[]>)
  return (items ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export async function photoPut(photo: QueuedPhoto) {
  await run('photos', 'readwrite', (store) => store.put(photo))
}

export async function photoDelete(clientUuid: string) {
  await run('photos', 'readwrite', (store) => store.delete(clientUuid))
}

export async function photosByOwner(owner: string): Promise<QueuedPhoto[]> {
  const items = await run<QueuedPhoto[]>('photos', 'readonly', (store) => store.index('owner').getAll(owner) as IDBRequest<QueuedPhoto[]>)
  return (items ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export async function consentPut(item: QueuedConsent) {
  await run('consents', 'readwrite', (store) => store.put(item))
}

export async function consentDelete(clientUuid: string) {
  await run('consents', 'readwrite', (store) => store.delete(clientUuid))
}

export async function consentsByOwner(owner: string): Promise<QueuedConsent[]> {
  const items = await run<QueuedConsent[]>('consents', 'readonly', (store) => store.index('owner').getAll(owner) as IDBRequest<QueuedConsent[]>)
  return (items ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export async function sharePut(item: QueuedShare) {
  await run('shares', 'readwrite', (store) => store.put(item))
}

export async function shareDelete(clientUuid: string) {
  await run('shares', 'readwrite', (store) => store.delete(clientUuid))
}

export async function sharesByOwner(owner: string): Promise<QueuedShare[]> {
  const items = await run<QueuedShare[]>('shares', 'readonly', (store) => store.index('owner').getAll(owner) as IDBRequest<QueuedShare[]>)
  return (items ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export async function registrationPut(item: QueuedRegistration) { await run('registrations', 'readwrite', (store) => store.put(item)) }
export async function registrationDelete(clientUuid: string) { await run('registrations', 'readwrite', (store) => store.delete(clientUuid)) }
export async function registrationsByOwner(owner: string): Promise<QueuedRegistration[]> {
  const items = await run<QueuedRegistration[]>('registrations', 'readonly', (store) => store.index('owner').getAll(owner) as IDBRequest<QueuedRegistration[]>)
  return (items ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}
export async function assignmentPut(item: QueuedAssignment) { await run('assignments', 'readwrite', (store) => store.put(item)) }
export async function assignmentDelete(clientUuid: string) { await run('assignments', 'readwrite', (store) => store.delete(clientUuid)) }
export async function assignmentsByOwner(owner: string): Promise<QueuedAssignment[]> {
  const items = await run<QueuedAssignment[]>('assignments', 'readonly', (store) => store.index('owner').getAll(owner) as IDBRequest<QueuedAssignment[]>)
  return (items ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

/** Ask the browser not to evict this data when the phone runs low on space. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false
    if (await navigator.storage.persisted?.()) return true
    return await navigator.storage.persist()
  } catch {
    return false
  }
}
