import { appEnvironment } from '../../../app/config/environment'
import { apiRequest } from './adminApi'

/** Same shape as LicenseService::status() in the backend. */
export type LicenseStatus = {
  acueducto: string | null
  contacto: string
  dias_restantes: number | null
  estado: 'vigente' | 'por_vencer' | 'gracia' | 'vencida' | 'sin_licencia' | 'invalida'
  gracia_hasta: string | null
  id: string | null
  mensaje: string
  restringido: boolean
  vence: string | null
}

/** Fired by apiClient when the server answers 402 (license inactive). */
export const LICENSE_INACTIVE_EVENT = 'undreocol:license-inactive'

const MOCK: LicenseStatus = {
  acueducto: 'Acueducto de demostración', contacto: 'Mateo Castro', dias_restantes: 365, estado: 'vigente',
  gracia_hasta: null, id: null, mensaje: 'Licencia de demostración.', restringido: false, vence: null,
}

export async function getLicense(signal?: AbortSignal): Promise<LicenseStatus> {
  if (appEnvironment.useMockApi) return MOCK
  return (await apiRequest<{ data: LicenseStatus }>('/admin/license', { signal })).data
}

export async function saveLicense(clave: string): Promise<LicenseStatus> {
  if (appEnvironment.useMockApi) return MOCK
  return (await apiRequest<{ data: LicenseStatus }>('/admin/license', { body: JSON.stringify({ clave }), method: 'PUT' })).data
}
