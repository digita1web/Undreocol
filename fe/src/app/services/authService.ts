import { appEnvironment } from '../config/environment'
import { fallbackData } from '../../modules/admin/data/mockData'
import type { Officer } from '../../types'

export type AppRole = 'admin' | 'petugas'
/** mustChangePassword: temporary/default password that must be replaced before using the app. */
export type AuthSession = { mustChangePassword?: boolean; token: string; role: AppRole; user?: { name?: string; email?: string } }

/** Fired when the API answers 423 PASSWORD_CHANGE_REQUIRED. */
export const PASSWORD_CHANGE_EVENT = 'undreocol:password-change-required'

const SESSION_KEY = 'pamsimas.auth.session.v1'
const SESSION_TTL_MS = 60 * 60 * 1000
// Readers work in the field without signal: a workday (matches the server).
const READER_SESSION_TTL_MS = 12 * 60 * 60 * 1000

type StoredSession = AuthSession & { lastActivityAt?: number }

export async function login(email: string, password: string): Promise<AuthSession> {
  if (appEnvironment.useMockApi) {
    const normalizedLogin = email.trim().toLowerCase()
    const adminLogin = normalizedLogin === 'admin' || normalizedLogin === 'admin@pamsimas.local'
    const officer = adminLogin ? null : findMockOfficer(normalizedLogin)
    const isValidAdmin = adminLogin && password === 'password'
    const isValidOfficer = officer?.status === 'Aktif' && officer.phone === password

    if (!isValidAdmin && !isValidOfficer) throw new Error('Usuario/correo o contraseña de prueba incorrectos.')

    const role: AppRole = isValidAdmin ? 'admin' : 'petugas'
    const session: StoredSession = {
      role,
      token: `mock-token-${role}`,
      user: { email, name: isValidAdmin ? 'Admin PAMSIMAS' : officer?.name },
      lastActivityAt: Date.now(),
    }
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session))
    return session
  }

  const response = await fetchOficina(`${appEnvironment.apiBaseUrl}/auth/login`, { body: JSON.stringify({ login: email, password }), headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, method: 'POST' })
  if (!response.ok) {
    // Solo 401/422 son «datos incorrectos»; lo demás se dice tal cual para no confundir.
    if (response.status === 401 || response.status === 422) throw new Error('Usuario/correo o contraseña incorrectos.')
    if (response.status === 429) throw new Error('Demasiados intentos seguidos. Espere un minuto y vuelva a intentar.')
    const payload = await response.json().catch(() => ({})) as { message?: string }
    throw new Error(payload.message ? `El servidor respondió: ${payload.message}` : `El PC de la oficina respondió con un error (${response.status}). Intente de nuevo en un momento.`)
  }
  return guardarSesion(await response.json() as RespuestaSesion)
}

type RespuestaSesion = { must_change_password?: boolean; token: string; user?: { role?: string; name?: string; email?: string } }

function guardarSesion(payload: RespuestaSesion): AuthSession {
  const role: AppRole = payload.user?.role === 'petugas' ? 'petugas' : 'admin'
  const session: StoredSession = { mustChangePassword: Boolean(payload.must_change_password), role, token: payload.token, user: payload.user, lastActivityAt: Date.now() }
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  window.localStorage.setItem('pamsimas.admin.token', payload.token)
  return session
}

/** Entra con el código del QR del administrador (app del lector). El código vale una sola vez. */
export async function pairWithCode(codigo: string): Promise<AuthSession> {
  const response = await fetchOficina(`${appEnvironment.apiBaseUrl}/auth/emparejar`, { body: JSON.stringify({ codigo }), headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, method: 'POST' })
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as { message?: string }
    if (response.status === 429) throw new Error('Demasiados intentos seguidos. Espere unos minutos y vuelva a intentar.')
    throw new Error(payload.message ?? `El PC de la oficina respondió con un error (${response.status}).`)
  }
  return guardarSesion(await response.json() as RespuestaSesion)
}

/** Mensaje cuando el celular o el navegador no logran comunicarse con el PC de la oficina. */
export const SIN_CONEXION_OFICINA = 'No se pudo conectar con el PC de la oficina. Revise que este celular esté en el Wi‑Fi de la oficina, que el PC esté encendido y que el certificado esté instalado (en el PC: Registros → Conectar un celular).'

/** fetch que convierte el error de red del navegador («Failed to fetch», en inglés) en un mensaje claro. */
async function fetchOficina(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch {
    throw new Error(SIN_CONEXION_OFICINA)
  }
}

/** «¿Olvidó su contraseña?» del administrador (correo de la cuenta + contraseña nueva del proveedor). */
export async function recoverAccount(correo: string, contrasena: string): Promise<string> {
  if (appEnvironment.useMockApi) return 'Modo de prueba: no se cambió nada.'

  const response = await fetchOficina(`${appEnvironment.apiBaseUrl}/auth/recuperar`, {
    body: JSON.stringify({ contrasena, correo }),
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    method: 'POST',
  })
  const payload = await response.json().catch(() => ({})) as { errors?: Record<string, string[]>, message?: string }
  if (response.status === 429) throw new Error('Demasiados intentos. Espere 15 minutos y vuelva a intentar.')
  if (!response.ok) throw new Error(payload.errors?.correo?.[0] ?? payload.message ?? 'No se pudo recuperar el acceso.')
  return payload.message ?? 'Listo. Entre con ese correo y esa contraseña.'
}

function findMockOfficer(login: string): Officer | null {
  let officers = fallbackData.officers

  try {
    const stored = window.localStorage.getItem('pamsimas.mock.officers.v1')
    if (stored) officers = JSON.parse(stored) as Officer[]
  } catch {
    officers = fallbackData.officers
  }

  return officers.find((officer) => {
    const username = officer.username.toLowerCase()
    return login === username || login === `${username}@pamsimas.local`
  }) ?? null
}

export function getSession(): AuthSession | null {
  const stored = window.localStorage.getItem(SESSION_KEY)
  if (!stored) return null
  try {
    const session = JSON.parse(stored) as StoredSession
    const ttl = session.role === 'petugas' ? READER_SESSION_TTL_MS : SESSION_TTL_MS
    if (session.lastActivityAt && Date.now() - session.lastActivityAt >= ttl) {
      window.localStorage.removeItem(SESSION_KEY)
      window.localStorage.removeItem('pamsimas.admin.token')
      return null
    }
    return session
  } catch { return null }
}

export function touchSession() {
  const stored = window.localStorage.getItem(SESSION_KEY)
  if (!stored) return
  try {
    const session = JSON.parse(stored) as StoredSession
    window.localStorage.setItem(SESSION_KEY, JSON.stringify({ ...session, lastActivityAt: Date.now() }))
  } catch {
    window.localStorage.removeItem(SESSION_KEY)
  }
}

/**
 * Thrown when the session is definitively invalid (no session, token
 * rejected, account inactive). Callers log the user out only for this type;
 * network or server errors must not end the session.
 */
export class SessionInvalidError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SessionInvalidError'
  }
}

export async function validateSession(): Promise<AuthSession> {
  const session = getSession()
  if (!session) throw new SessionInvalidError('No hay una sesión activa.')
  if (appEnvironment.useMockApi) return session

  const response = await fetch(`${appEnvironment.apiBaseUrl}/auth/me`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${session.token}` },
  })
  if (response.status === 401 || response.status === 403) throw new SessionInvalidError('La sesión terminó.')
  if (!response.ok) throw new Error(`Error del servidor (${response.status}).`)
  const payload = await response.json() as { data: { email?: string; must_change_password?: boolean; name?: string; role: AppRole; status?: string } }
  if (payload.data.status !== 'aktif') throw new SessionInvalidError('La cuenta está inactiva.')
  const validatedSession = { ...session, mustChangePassword: Boolean(payload.data.must_change_password), role: payload.data.role, user: payload.data, lastActivityAt: Date.now() }
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(validatedSession))
  return validatedSession
}

/** Marks the session as requiring a password change and notifies the app. */
export function markPasswordChangeRequired() {
  const session = getSession()
  if (session && !session.mustChangePassword) {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify({ ...session, mustChangePassword: true }))
  }
  window.dispatchEvent(new CustomEvent(PASSWORD_CHANGE_EVENT))
}

/** The logged-in user replaces their own password (temporary or not). */
export async function changePassword(currentPassword: string, password: string, passwordConfirmation: string): Promise<void> {
  const session = getSession()
  if (!session) throw new SessionInvalidError('No hay una sesión activa.')

  if (!appEnvironment.useMockApi) {
    const response = await fetch(`${appEnvironment.apiBaseUrl}/auth/change-password`, {
      body: JSON.stringify({ current_password: currentPassword, password, password_confirmation: passwordConfirmation }),
      headers: { Accept: 'application/json', Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' },
      method: 'POST',
    })
    if (response.status === 401) throw new SessionInvalidError('La sesión terminó.')
    if (!response.ok) {
      const payload = await response.json().catch(() => ({})) as { errors?: Record<string, string[]>; message?: string }
      throw new Error(Object.values(payload.errors ?? {}).flat()[0] ?? payload.message ?? 'No se pudo cambiar la contraseña.')
    }
  }

  window.localStorage.setItem(SESSION_KEY, JSON.stringify({ ...session, mustChangePassword: false, lastActivityAt: Date.now() }))
}

export function logout() {
  const session = getSession()
  if (!appEnvironment.useMockApi && session?.token) {
    void fetch(`${appEnvironment.apiBaseUrl}/auth/logout`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${session.token}` },
      method: 'POST',
    }).catch(() => undefined)
  }
  window.localStorage.removeItem(SESSION_KEY)
  window.localStorage.removeItem('pamsimas.admin.token')
}
