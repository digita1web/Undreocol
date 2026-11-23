import { appEnvironment } from '../../../app/config/environment'
import { apiRequest } from './adminApi'

/** Same shape as UpdateService::state() in the backend. */
export type UpdateStatus = {
  activas: boolean
  automatica: boolean
  disponible: { fecha: string | null, notas: string, tamano: number, version: string } | null
  en_curso: boolean
  error: string | null
  instalada: string
  resultado: { estado: 'ok' | 'error', fecha: string, mensaje: string, version: string | null } | null
  revisado: string | null
  solicitada: boolean
  ventana: string
}

const MOCK: UpdateStatus = {
  activas: true, automatica: false, disponible: null, en_curso: false, error: null, instalada: 'demostración',
  resultado: null, revisado: null, solicitada: false, ventana: '1:00 a 4:59 a. m.',
}

export async function getUpdates(signal?: AbortSignal): Promise<UpdateStatus> {
  if (appEnvironment.useMockApi) return MOCK
  return (await apiRequest<{ data: UpdateStatus }>('/admin/actualizaciones', { signal })).data
}

export async function searchUpdates(): Promise<UpdateStatus> {
  if (appEnvironment.useMockApi) return MOCK
  return (await apiRequest<{ data: UpdateStatus }>('/admin/actualizaciones/buscar', { method: 'POST' })).data
}

export async function applyUpdate(): Promise<UpdateStatus> {
  if (appEnvironment.useMockApi) return MOCK
  return (await apiRequest<{ data: UpdateStatus }>('/admin/actualizaciones/aplicar', { method: 'POST' })).data
}

export async function setAutomaticUpdates(automatica: boolean): Promise<UpdateStatus> {
  if (appEnvironment.useMockApi) return { ...MOCK, automatica }
  return (await apiRequest<{ data: UpdateStatus }>('/admin/actualizaciones', { body: JSON.stringify({ automatica }), method: 'PUT' })).data
}
