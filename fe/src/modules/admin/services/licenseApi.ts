import { appEnvironment } from '../../../app/config/environment'
import { apiRequest } from './adminApi'

/** Same shape as LicenseService::status() in the backend. */
export type LicenseStatus = {
  acueducto: string | null
  activacion_en_linea?: boolean
  aviso_renovacion?: string | null
  cuenta?: string | null
  contacto: string
  dias_restantes: number | null
  estado: 'vigente' | 'por_vencer' | 'gracia' | 'vencida' | 'sin_licencia' | 'invalida' | 'otro_equipo'
  gracia_hasta: string | null
  id: string | null
  mensaje: string
  restringido: boolean
  ultima_renovacion?: string | null
  vence: string | null
  vinculado?: boolean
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

/** Activa este PC con el correo y la contraseña que entregó el proveedor (servidor en línea). */
export async function activateLicense(correo: string, contrasena: string): Promise<LicenseStatus> {
  if (appEnvironment.useMockApi) return MOCK
  return (await apiRequest<{ data: LicenseStatus }>('/admin/license/activar', { body: JSON.stringify({ contrasena, correo }), method: 'POST' })).data
}

/** Pide ya la licencia vigente al servidor (si el proveedor acaba de renovarla). */
export async function renewLicense(): Promise<LicenseStatus> {
  if (appEnvironment.useMockApi) return MOCK
  return (await apiRequest<{ data: LicenseStatus }>('/admin/license/renovar', { method: 'POST' })).data
}
