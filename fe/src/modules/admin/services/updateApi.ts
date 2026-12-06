import { appEnvironment } from '../../../app/config/environment'
import { apiRequest } from './adminApi'

/** Same shape as UpdateService::state() in the backend. */
export type UpdateStatus = {
  activas: boolean
  automatica: boolean
  /** Avance de «Descargar versión nueva» (null si no hay versión nueva). */
  descarga: { descargados: number, lista: boolean, total: number } | null
  disponible: { fecha: string | null, notas: string, tamano: number, version: string } | null
  en_curso: boolean
  error: string | null
  /** La tarea de Windows se arrancó al momento al pedir la instalación. */
  iniciada: boolean
  instalada: string
  resultado: { estado: 'ok' | 'error', fecha: string, mensaje: string, version: string | null } | null
  revisado: string | null
  solicitada: boolean
  /** Última versión publicada (aunque no sea más nueva): para mostrar que está al día. */
  ultima?: { fecha: string | null, version: string } | null
  ventana: string
}

const MOCK: UpdateStatus = {
  activas: true, automatica: false, descarga: null, disponible: null, en_curso: false, error: null, iniciada: false, instalada: 'demostración',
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

/** Baja el siguiente pedazo de la versión nueva y devuelve el avance (llamar en bucle). */
export async function downloadUpdateStep(): Promise<UpdateStatus> {
  if (appEnvironment.useMockApi) return MOCK
  return (await apiRequest<{ data: UpdateStatus }>('/admin/actualizaciones/descargar', { method: 'POST' })).data
}

export async function setAutomaticUpdates(automatica: boolean): Promise<UpdateStatus> {
  if (appEnvironment.useMockApi) return { ...MOCK, automatica }
  return (await apiRequest<{ data: UpdateStatus }>('/admin/actualizaciones', { body: JSON.stringify({ automatica }), method: 'PUT' })).data
}
