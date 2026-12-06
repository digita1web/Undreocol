import { apiRequest, NetworkError } from '../services/apiClient'
import { getSession } from '../services/authService'
import type { FieldCustomer, FieldMeterHistory } from '../../modules/petugas/data/petugasData'
import { assignmentDelete, assignmentPut, assignmentsByOwner, consentDelete, consentPut, consentsByOwner, photoDelete, photoPut, photosByOwner, queueByOwner, queueDelete, queueGet, queuePut, registrationDelete, registrationPut, registrationsByOwner, shareDelete, sharePut, sharesByOwner, type ConsentMethod, type QueuedAssignment, type QueuedConsent, type QueuedReading, type QueuedRegistration, type QueuedShare, type ShareChannel } from './offlineDb'

/** Server rejections after which a receipt record is dropped (the message already left). */
const SHARE_MAX_REJECTIONS = 5

/**
 * Offline-first synchronisation of meter readings.
 *
 * Guarantees:
 *  - every reading is written to the phone BEFORE any network attempt;
 *  - each reading carries a UUID made on the phone, so the server ignores a
 *    second copy (status "duplicate") — retries are always safe;
 *  - an item leaves the queue only after the server answers created/duplicate;
 *  - conflicts (customer already read that month) are never overwritten: the
 *    server keeps the phone value for the admin; the phone marks it;
 *  - only one synchronisation runs at a time (also across tabs).
 */

export const QUEUE_CHANGED_EVENT = 'undreocol:queue-changed'
const BATCH_SIZE = 50

export type SyncSummary = {
  conflicts: number
  photosPending: number
  photosUploaded: number
  customers: FieldCustomer[]
  offline: boolean
  rejected: number
  remaining: number
  synced: number
}

type SyncResult =
  | { client_uuid: string; customer: FieldCustomer; status: 'created' | 'duplicate' }
  | { client_uuid: string; existing: { current_meter: number; previous_meter: number; recorded_at?: string | null }; message: string; status: 'conflict' }
  | { client_uuid: string; message: string; status: 'rejected' }

export function currentOwner(): string | null {
  const user = getSession()?.user as { email?: string; username?: string } | undefined
  return user?.username ?? user?.email ?? null
}

function notifyQueueChanged() {
  window.dispatchEvent(new CustomEvent(QUEUE_CHANGED_EVENT))
}

function newUuid() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  // RFC 4122 v4 fallback for old browsers.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

/** Saves a reading (and its photo) on the phone. Never touches the network. */
export async function enqueueReading(input: {
  currentMeter: number
  customer: FieldCustomer
  ocrConfidence?: number | null
  ocrValue?: number | null
  period: string
  photo?: Blob | null
  previousMeter: number | null
}): Promise<QueuedReading> {
  const owner = currentOwner()
  if (!owner) throw new Error('No hay una sesión activa.')
  if (!input.customer.backendId) throw new Error('El suscriptor no tiene identificador del servidor; sincronice la ruta con señal.')
  const [year, month] = input.period.split('-').map(Number)
  const now = new Date().toISOString()
  const item: QueuedReading = {
    attempts: 0,
    clientUuid: newUuid(),
    createdAt: now,
    currentMeter: input.currentMeter,
    customerBackendId: input.customer.backendId,
    customerId: input.customer.id,
    customerName: input.customer.name,
    ocrConfidence: input.ocrConfidence ?? null,
    ocrValue: input.ocrValue ?? null,
    owner,
    periodMonth: month,
    periodYear: year,
    previousMeter: input.previousMeter,
    recordedAt: now,
    status: 'pending',
    updatedAt: now,
  }
  // Photo first: a reading in the queue always has its photo stored.
  if (input.photo) await photoPut({ attempts: 0, blob: input.photo, clientUuid: item.clientUuid, createdAt: now, owner })
  await queuePut(item)
  notifyQueueChanged()
  return item
}

/**
 * Saves a data-protection authorization (with the signature) on the phone.
 * Never touches the network; syncNow() sends it. Same guarantees as readings:
 * UUID from the phone, leaves the queue only when the server answers created/duplicate.
 */
export async function enqueueConsent(input: {
  customer: FieldCustomer
  email: string | null
  method: ConsentMethod
  phone: string | null
  signature: Blob | null
  textVersion: string
  witnessName: string | null
}): Promise<QueuedConsent> {
  const owner = currentOwner()
  if (!owner) throw new Error('No hay una sesión activa.')
  if (!input.customer.backendId) throw new Error('El suscriptor no tiene identificador del servidor; sincronice la ruta con señal.')
  if (!input.phone && !input.email) throw new Error('Escriba un celular o un correo.')
  if (input.method === 'signature' && !input.signature) throw new Error('Falta la firma del suscriptor.')
  if (input.method === 'verbal' && !input.witnessName?.trim()) throw new Error('Escriba el nombre del testigo.')
  const now = new Date().toISOString()
  const item: QueuedConsent = {
    acceptedAt: now,
    attempts: 0,
    clientUuid: newUuid(),
    createdAt: now,
    customerBackendId: input.customer.backendId,
    customerId: input.customer.id,
    customerName: input.customer.name,
    email: input.email,
    method: input.method,
    owner,
    phone: input.phone,
    signature: input.method === 'signature' ? input.signature : null,
    textVersion: input.textVersion,
    witnessName: input.method === 'verbal' ? input.witnessName!.trim() : null,
  }
  await consentPut(item)
  notifyQueueChanged()
  return item
}

export async function listConsents(): Promise<QueuedConsent[]> {
  const owner = currentOwner()
  return owner ? await consentsByOwner(owner) : []
}

/** Authorizations stored on the phone that the server has not confirmed yet. */
export async function pendingConsentCount(): Promise<number> {
  return (await listConsents().catch(() => [])).length
}

/** The reader no longer wants to send this authorization (e.g. the subscriber changed their mind). */
export async function discardConsent(clientUuid: string) {
  await consentDelete(clientUuid)
  notifyQueueChanged()
}

/**
 * Records on the phone that the reader sent a receipt (WhatsApp or email).
 * Never touches the network; syncNow() reports it to the office.
 */
export async function enqueueShare(input: { amount: number; channel: ShareChannel; customer: FieldCustomer; period: string }): Promise<QueuedShare> {
  const owner = currentOwner()
  if (!owner) throw new Error('No hay una sesión activa.')
  if (!input.customer.backendId) throw new Error('El suscriptor no tiene identificador del servidor; sincronice la ruta con señal.')
  const now = new Date().toISOString()
  const item: QueuedShare = {
    amount: input.amount,
    attempts: 0,
    channel: input.channel,
    clientUuid: newUuid(),
    createdAt: now,
    customerBackendId: input.customer.backendId,
    customerId: input.customer.id,
    owner,
    period: input.period,
    sharedAt: now,
  }
  await sharePut(item)
  notifyQueueChanged()
  return item
}

export async function listShares(): Promise<QueuedShare[]> {
  const owner = currentOwner()
  return owner ? await sharesByOwner(owner) : []
}

export async function pendingShareCount(): Promise<number> {
  return (await listShares().catch(() => [])).length
}

export async function listQueue(): Promise<QueuedReading[]> {
  const owner = currentOwner()
  return owner ? await queueByOwner(owner) : []
}

/** Rejected reading corrected by the reader: back to pending with the new value. */
export async function retryReading(clientUuid: string, currentMeter?: number) {
  const item = await queueGet(clientUuid)
  if (!item) return
  await queuePut({ ...item, currentMeter: currentMeter ?? item.currentMeter, message: undefined, status: 'pending', updatedAt: new Date().toISOString() })
  notifyQueueChanged()
}

/** Remove an item the reader no longer wants to send (rejected or already reported conflict). */
export async function discardReading(clientUuid: string) {
  await queueDelete(clientUuid)
  await photoDelete(clientUuid)
  notifyQueueChanged()
}

let running: Promise<SyncSummary> | null = null
let rerun: Promise<SyncSummary> | null = null

/**
 * Sends pending readings. Safe to call often. A call made while a run is in
 * progress waits for it and then runs ONE more time, so whatever was queued in
 * the meantime (a second reading, a receipt record) goes out right away instead
 * of waiting for the next automatic sync. Calls during that wait share it.
 */
export function syncNow(): Promise<SyncSummary> {
  if (running) {
    rerun ??= running.catch(() => undefined).then(() => { rerun = null; return syncNow() })
    return rerun
  }
  const work = async () => {
    if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks) {
      return await navigator.locks.request('undreocol-sync', () => doSync())
    }
    return await doSync()
  }
  running = work().finally(() => { running = null })
  return running
}

async function doSync(): Promise<SyncSummary> {
  const summary: SyncSummary = { conflicts: 0, customers: [], offline: false, photosPending: 0, photosUploaded: 0, rejected: 0, remaining: 0, synced: 0 }
  const owner = currentOwner()
  if (!owner) return summary

  let pending = (await queueByOwner(owner)).filter((item) => item.status === 'pending')
  while (pending.length > 0) {
    const batch = pending.slice(0, BATCH_SIZE)
    let results: SyncResult[]
    try {
      const response = await apiRequest<{ results: SyncResult[] }>('/petugas/meter-readings/sync', {
        body: JSON.stringify({
          readings: batch.map((item) => ({
            client_uuid: item.clientUuid,
            current_meter: item.currentMeter,
            customer_id: item.customerBackendId,
            period_month: item.periodMonth,
            period_year: item.periodYear,
            ocr_confidence: item.ocrConfidence ?? null,
            ocr_value: item.ocrValue ?? null,
            previous_meter: item.previousMeter,
            recorded_at: item.recordedAt,
          })),
        }),
        method: 'POST',
      })
      results = response.results
    } catch (error) {
      // No signal / server off: keep everything pending and stop for now.
      // Other errors (expired session, password change) also keep the queue.
      await Promise.all(batch.map((item) => queuePut({ ...item, attempts: item.attempts + 1, updatedAt: new Date().toISOString() })))
      summary.offline = error instanceof NetworkError
      break
    }

    for (const result of results) {
      const item = batch.find((candidate) => candidate.clientUuid === result.client_uuid)
      if (!item) continue
      if (result.status === 'created' || result.status === 'duplicate') {
        await queueDelete(item.clientUuid)
        summary.synced++
        summary.customers.push(result.customer)
      } else if (result.status === 'conflict') {
        await queuePut({
          ...item,
          existing: { currentMeter: result.existing.current_meter, previousMeter: result.existing.previous_meter, recordedAt: result.existing.recorded_at },
          message: result.message,
          status: 'conflict',
          updatedAt: new Date().toISOString(),
        })
        summary.conflicts++
      } else if (result.status === 'rejected') {
        await queuePut({ ...item, message: result.message, status: 'rejected', updatedAt: new Date().toISOString() })
        summary.rejected++
      }
    }
    // Items without an answer (should not happen) stay pending for the next run.
    pending = (await queueByOwner(owner)).filter((item) => item.status === 'pending' && !batch.some((sent) => sent.clientUuid === item.clientUuid))
  }

  summary.remaining = (await queueByOwner(owner)).filter((item) => item.status === 'pending').length
  if (!summary.offline) await sendConsents(owner, summary)
  // Suscriptores nuevos y medidores asignados en campo (después de las autorizaciones).
  if (!summary.offline) await sendRegistrations(owner, summary)
  if (!summary.offline) await sendAssignments(owner, summary)
  // After the consents: a receipt may only be recorded once its authorization is in.
  if (!summary.offline) await sendShares(owner, summary)
  if (!summary.offline) await uploadPhotos(owner, summary)
  summary.photosPending = (await photosByOwner(owner)).length
  notifyQueueChanged()
  return summary
}

/**
 * Uploads photos whose reading is already on the server (confirmed and gone
 * from the queue, or kept as a conflict). Pending/rejected readings keep
 * their photo until they are sent. 404 = reading not on the server yet: keep.
 */
async function uploadPhotos(owner: string, summary: SyncSummary) {
  const queue = await queueByOwner(owner)
  const waiting = new Set(queue.filter((item) => item.status === 'pending' || item.status === 'rejected').map((item) => item.clientUuid))
  for (const photo of await photosByOwner(owner)) {
    if (waiting.has(photo.clientUuid)) continue
    const form = new FormData()
    form.append('client_uuid', photo.clientUuid)
    form.append('photo', photo.blob, `${photo.clientUuid}.jpg`)
    try {
      await apiRequest('/petugas/meter-readings/photo', { body: form, method: 'POST' })
      await photoDelete(photo.clientUuid)
      summary.photosUploaded++
    } catch (error) {
      if (error instanceof NetworkError) {
        summary.offline = true
        return
      }
      const message = error instanceof Error ? error.message : 'Error al subir la foto.'
      // "not on the server yet" is normal right after a conflict/sync race: retry later.
      await photoPut({ ...photo, attempts: photo.attempts + 1, error: /todavía no está en el servidor/.test(message) ? undefined : message })
    }
  }
}

/**
 * Sends the authorizations (one request each: data + signature, all or nothing).
 * created/duplicate = confirmed, leaves the queue. Any other error keeps it queued
 * with the message, so nothing a subscriber signed is ever lost by a failed send.
 */
async function sendConsents(owner: string, summary: SyncSummary) {
  for (const item of await consentsByOwner(owner)) {
    const form = new FormData()
    form.append('client_uuid', item.clientUuid)
    form.append('customer_id', String(item.customerBackendId))
    form.append('method', item.method)
    form.append('text_version', item.textVersion)
    form.append('accepted_at', item.acceptedAt)
    if (item.phone) form.append('phone', item.phone)
    if (item.email) form.append('email', item.email)
    if (item.witnessName) form.append('witness_name', item.witnessName)
    if (item.signature) form.append('signature', item.signature, `${item.clientUuid}.png`)
    try {
      const response = await apiRequest<{ data: FieldCustomer; status: 'created' | 'duplicate' }>('/petugas/consents', { body: form, method: 'POST' })
      await consentDelete(item.clientUuid)
      summary.customers.push(response.data)
    } catch (error) {
      if (error instanceof NetworkError) {
        summary.offline = true
        return
      }
      await consentPut({ ...item, attempts: item.attempts + 1, message: error instanceof Error ? error.message : 'No se pudo enviar la autorización.' })
    }
  }
}

/**
 * Reports the receipts sent from the phone. created/duplicate = recorded. A
 * server rejection keeps it with the message and retries; after a few
 * rejections it is dropped (only the record is lost, the message already left).
 */
async function sendShares(owner: string, summary: SyncSummary) {
  for (const item of await sharesByOwner(owner)) {
    try {
      const response = await apiRequest<{ data: FieldCustomer; status: 'created' | 'duplicate' }>('/petugas/receipt-shares', {
        body: JSON.stringify({
          amount: item.amount,
          channel: item.channel,
          client_uuid: item.clientUuid,
          customer_id: item.customerBackendId,
          period: item.period,
          shared_at: item.sharedAt,
        }),
        method: 'POST',
      })
      await shareDelete(item.clientUuid)
      summary.customers.push(response.data)
    } catch (error) {
      if (error instanceof NetworkError) {
        summary.offline = true
        return
      }
      if (item.attempts + 1 >= SHARE_MAX_REJECTIONS) await shareDelete(item.clientUuid)
      else await sharePut({ ...item, attempts: item.attempts + 1, message: error instanceof Error ? error.message : 'No se pudo registrar el envío.' })
    }
  }
}

/**
 * Suscriptores nuevos de campo: un envío por registro (datos + firma + primera lectura con foto,
 * todo o nada). created/duplicate = confirmado. Un rechazo (cédula o medidor ya registrados,
 * manzana ajena) queda con el mensaje para que el lector lo corrija o lo descarte.
 */
async function sendRegistrations(owner: string, summary: SyncSummary) {
  for (const item of await registrationsByOwner(owner)) {
    const form = new FormData()
    const campos: Record<string, string | number | null> = {
      client_uuid: item.clientUuid, consent_uuid: item.consentUuid, reading_uuid: item.readingUuid, name: item.name,
      document_number: item.documentNumber, phone: item.phone, email: item.email, rt_id: item.rtId, lote: item.lote,
      new_manzana: item.newManzana ?? null, new_barrio: item.newBarrio ?? null, new_zona_id: item.newZonaId ?? null,
      meter_serial: item.meterSerial, meter_manufactured_on: item.meterManufacturedOn, consent_method: item.consentMethod,
      witness_name: item.witnessName, text_version: item.textVersion, accepted_at: item.acceptedAt,
      current_meter: item.currentMeter, period_month: item.periodMonth, period_year: item.periodYear, recorded_at: item.createdAt,
    }
    for (const [clave, valor] of Object.entries(campos)) if (valor !== null && valor !== '') form.append(clave, String(valor))
    if (item.signature) form.append('signature', item.signature, `${item.consentUuid}.png`)
    if (item.photo && item.currentMeter !== null) form.append('photo', item.photo, `${item.readingUuid}.jpg`)
    try {
      const response = await apiRequest<{ data: FieldCustomer; status: 'created' | 'duplicate' }>('/petugas/customers', { body: form, method: 'POST' })
      await registrationDelete(item.clientUuid)
      summary.customers.push(response.data)
    } catch (error) {
      if (error instanceof NetworkError) {
        summary.offline = true
        return
      }
      await registrationPut({ ...item, attempts: item.attempts + 1, message: error instanceof Error ? error.message : 'No se pudo registrar el suscriptor.' })
    }
  }
}

async function sendAssignments(owner: string, summary: SyncSummary) {
  for (const item of await assignmentsByOwner(owner)) {
    try {
      const response = await apiRequest<{ data: FieldCustomer }>('/petugas/meters/assign', {
        body: JSON.stringify({ customer_id: item.customerBackendId, meter_manufactured_on: item.meterManufacturedOn, meter_serial: item.meterSerial, replace: item.replace }),
        method: 'POST',
      })
      await assignmentDelete(item.clientUuid)
      summary.customers.push(response.data)
    } catch (error) {
      if (error instanceof NetworkError) {
        summary.offline = true
        return
      }
      await assignmentPut({ ...item, attempts: item.attempts + 1, message: error instanceof Error ? error.message : 'No se pudo asignar el medidor.' })
    }
  }
}

/** Guarda en el celular un suscriptor nuevo de campo. No toca la red; syncNow() lo envía. */
export async function enqueueRegistration(input: Omit<QueuedRegistration, 'attempts' | 'clientUuid' | 'consentUuid' | 'readingUuid' | 'createdAt' | 'owner' | 'acceptedAt'>): Promise<QueuedRegistration> {
  const owner = currentOwner()
  if (!owner) throw new Error('No hay una sesión activa.')
  const now = new Date().toISOString()
  const item: QueuedRegistration = { ...input, acceptedAt: now, attempts: 0, clientUuid: newUuid(), consentUuid: newUuid(), createdAt: now, owner, readingUuid: newUuid() }
  await registrationPut(item)
  notifyQueueChanged()
  return item
}

export async function listRegistrations(): Promise<QueuedRegistration[]> {
  const owner = currentOwner()
  return owner ? await registrationsByOwner(owner) : []
}

export async function discardRegistration(clientUuid: string) {
  await registrationDelete(clientUuid)
  notifyQueueChanged()
}

/** Guarda en el celular la serie asignada a un suscriptor existente. */
export async function enqueueAssignment(input: { customer: FieldCustomer; meterManufacturedOn: string | null; meterSerial: string; replace: boolean }): Promise<QueuedAssignment> {
  const owner = currentOwner()
  if (!owner) throw new Error('No hay una sesión activa.')
  if (!input.customer.backendId) throw new Error('El suscriptor no tiene identificador del servidor; sincronice la ruta con señal.')
  const item: QueuedAssignment = {
    attempts: 0, clientUuid: newUuid(), createdAt: new Date().toISOString(), customerBackendId: input.customer.backendId, customerId: input.customer.id,
    meterManufacturedOn: input.meterManufacturedOn, meterSerial: input.meterSerial, owner, replace: input.replace,
  }
  await assignmentPut(item)
  notifyQueueChanged()
  return item
}

export async function listAssignments(): Promise<QueuedAssignment[]> {
  const owner = currentOwner()
  return owner ? await assignmentsByOwner(owner) : []
}

export async function discardAssignment(clientUuid: string) {
  await assignmentDelete(clientUuid)
  notifyQueueChanged()
}

/** Pendientes de suscriptores y medidores (para la sincronización automática). */
export async function pendingFieldRegistryCount(): Promise<number> {
  return (await listRegistrations().catch(() => [])).length + (await listAssignments().catch(() => [])).length
}

/** Medidores asignados en el celular se ven ya en la ruta, antes de que la oficina los confirme. */
export function applyAssignmentsToCustomers(customers: FieldCustomer[], assignments: QueuedAssignment[]): FieldCustomer[] {
  if (assignments.length === 0) return customers
  return customers.map((customer) => {
    const latest = assignments.filter((item) => item.customerBackendId === customer.backendId && !item.message).at(-1)
    return latest ? { ...customer, meterSerial: latest.meterSerial } : customer
  })
}

/** Photos stored on the phone that the server does not have yet. */
export async function pendingPhotoCount(): Promise<number> {
  const owner = currentOwner()
  return owner ? (await photosByOwner(owner)).length : 0
}

/**
 * Overlays readings still on the phone onto the downloaded route, so the app
 * shows them as recorded (and does not offer the same customer again).
 */
export function applyQueueToCustomers(customers: FieldCustomer[], queue: QueuedReading[]): FieldCustomer[] {
  if (queue.length === 0) return customers
  return customers.map((customer) => {
    const items = queue.filter((item) => item.customerId === customer.id || item.customerBackendId === customer.backendId)
    if (items.length === 0) return customer
    let next = customer
    for (const item of items) {
      const period = `${item.periodYear}-${String(item.periodMonth).padStart(2, '0')}`
      if (next.meterHistory?.some((reading) => reading.period === period && reading.status !== 'pending-sync')) continue
      const previousMeter = item.previousMeter ?? next.currentMeter ?? 0
      const entry: FieldMeterHistory = {
        billAmount: 0,
        currentMeter: item.currentMeter,
        period,
        previousMeter,
        status: 'pending-sync',
        submittedAt: item.recordedAt.slice(0, 10),
        usage: Math.max(item.currentMeter - previousMeter, 0),
      }
      next = {
        ...next,
        currentMeter: item.currentMeter,
        lastMeter: previousMeter,
        meterHistory: [entry, ...(next.meterHistory ?? []).filter((reading) => reading.period !== period)],
        meterStatus: 'Sudah Dicatat',
        meterSubmittedAt: entry.submittedAt,
      }
    }
    return next
  })
}

/**
 * Authorizations still on the phone count as given for the reader: the contact
 * data shows (and the receipt can be sent) before the office confirms it.
 */
export function applyConsentsToCustomers(customers: FieldCustomer[], consents: QueuedConsent[]): FieldCustomer[] {
  if (consents.length === 0) return customers
  return customers.map((customer) => {
    const latest = consents.filter((item) => item.customerBackendId === customer.backendId).at(-1)
    if (!latest) return customer
    return { ...customer, contactConsentAt: latest.acceptedAt, contactEmail: latest.email, contactPhone: latest.phone }
  })
}

/** Receipts sent from the phone show as sent before the office records them. */
export function applySharesToCustomers(customers: FieldCustomer[], shares: QueuedShare[]): FieldCustomer[] {
  if (shares.length === 0) return customers
  return customers.map((customer) => {
    const latest = shares.filter((item) => item.customerBackendId === customer.backendId).at(-1)
    if (!latest) return customer
    if (customer.lastReceiptShare && customer.lastReceiptShare.sharedAt >= latest.sharedAt) return customer
    return { ...customer, lastReceiptShare: { channel: latest.channel, period: latest.period, sharedAt: latest.sharedAt } }
  })
}
