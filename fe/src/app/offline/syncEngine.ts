import { apiRequest, NetworkError } from '../services/apiClient'
import { getSession } from '../services/authService'
import type { FieldCustomer, FieldMeterHistory } from '../../modules/petugas/data/petugasData'
import { photoDelete, photoPut, photosByOwner, queueByOwner, queueDelete, queueGet, queuePut, type QueuedReading } from './offlineDb'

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

/** Sends pending readings. Safe to call often; concurrent calls share one run. */
export function syncNow(): Promise<SyncSummary> {
  if (running) return running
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
