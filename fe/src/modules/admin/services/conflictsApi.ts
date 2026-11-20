import { appEnvironment } from '../../../app/config/environment'
import { createIdempotencyKey } from '../../../app/services/apiClient'
import { apiRequest } from './adminApi'

/** Readings from a phone for a customer/period that already had one. */
export type MeterConflict = {
  createdAt: string | null
  customerCode: string
  customerName: string
  existing: { billPaid: boolean; currentMeter: number; previousMeter: number; recordedAt: string | null } | null
  id: number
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
  id: number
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
    id: item.id,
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

export async function resolveMeterConflict(id: number, action: 'accept' | 'discard', note?: string): Promise<MeterConflict> {
  const response = await apiRequest<{ data: Payload }>(`/admin/meter-reading-conflicts/${id}/${action}`, {
    body: JSON.stringify({ note: note || undefined }),
    headers: { 'Idempotency-Key': createIdempotencyKey(`conflict-${action}`) },
    method: 'POST',
  })
  return map(response.data)
}
