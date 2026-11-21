import { appEnvironment } from '../../../app/config/environment'
import { createIdempotencyKey } from '../../../app/services/apiClient'
import { apiRequest, fetchAdminBlobUrl } from './adminApi'

/** Readings from a phone for a customer/period that already had one. */
export type MeterConflict = {
  createdAt: string | null
  customerCode: string
  customerName: string
  existing: { billPaid: boolean; currentMeter: number; previousMeter: number; recordedAt: string | null } | null
  existingHasPhoto: boolean
  existingReadingId: number | null
  hasPhoto: boolean
  id: number
  ocrValue: number | null
  officerName: string
  period: string
  phone: { currentMeter: number; previousMeter: number | null; recordedAt: string | null }
  resolutionNote: string | null
  status: 'open' | 'accepted' | 'discarded'
}

type Payload = {
  created_at: string | null
  customer_code: string | null
  customer_name: string | null
  existing: { bill_paid: boolean; current_meter: number; previous_meter: number; recorded_at: string | null } | null
  existing_has_photo?: boolean
  existing_reading_id?: number | null
  has_photo?: boolean
  id: number
  ocr_value?: number | null
  officer_name: string | null
  period: string
  phone: { current_meter: number; previous_meter: number | null; recorded_at: string | null }
  resolution_note: string | null
  status: MeterConflict['status']
}

function map(item: Payload): MeterConflict {
  return {
    createdAt: item.created_at,
    customerCode: item.customer_code ?? '-',
    customerName: item.customer_name ?? '-',
    existing: item.existing ? { billPaid: item.existing.bill_paid, currentMeter: item.existing.current_meter, previousMeter: item.existing.previous_meter, recordedAt: item.existing.recorded_at } : null,
    existingHasPhoto: Boolean(item.existing_has_photo),
    existingReadingId: item.existing_reading_id ?? null,
    hasPhoto: Boolean(item.has_photo),
    id: item.id,
    ocrValue: item.ocr_value ?? null,
    officerName: item.officer_name ?? '-',
    period: item.period,
    phone: { currentMeter: item.phone.current_meter, previousMeter: item.phone.previous_meter, recordedAt: item.phone.recorded_at },
    resolutionNote: item.resolution_note,
    status: item.status,
  }
}

export async function listMeterConflicts(status: 'open' | 'all', signal?: AbortSignal): Promise<MeterConflict[]> {
  if (appEnvironment.useMockApi) return []
  const response = await apiRequest<{ data: Payload[] }>(`/admin/meter-reading-conflicts?status=${status}`, { signal })
  return response.data.map(map)
}

/**
 * Opens a private meter photo (needs the admin token, so it is downloaded
 * first). The tab is opened right away, inside the click, so the browser does
 * not block it as a pop-up when the download is slow.
 */
export async function openMeterPhoto(kind: 'conflict' | 'reading', id: number) {
  const tab = window.open('', '_blank')
  try {
    const url = await fetchAdminBlobUrl(kind === 'conflict' ? `/admin/meter-reading-conflicts/${id}/photo` : `/admin/meter-readings/${id}/photo`)
    if (tab) tab.location.href = url
    else window.location.assign(url)
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (error) {
    tab?.close()
    throw error
  }
}

export async function resolveMeterConflict(id: number, action: 'accept' | 'discard', note?: string): Promise<MeterConflict> {
  const response = await apiRequest<{ data: Payload }>(`/admin/meter-reading-conflicts/${id}/${action}`, {
    body: JSON.stringify({ note: note || undefined }),
    headers: { 'Idempotency-Key': createIdempotencyKey(`conflict-${action}`) },
    method: 'POST',
  })
  return map(response.data)
}
