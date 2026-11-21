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

  const response = await fetch(`${appEnvironment.apiBaseUrl}/auth/login`, { body: JSON.stringify({ login: email, password }), headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, method: 'POST' })
  if (!response.ok) throw new Error('Usuario/correo o contraseña incorrectos.')
  const payload = await response.json() as { must_change_password?: boolean; token: string; user?: { role?: string; name?: string; email?: string } }
  const role: AppRole = payload.user?.role === 'petugas' ? 'petugas' : 'admin'
  const session: StoredSession = { mustChangePassword: Boolean(payload.must_change_password), role, token: payload.token, user: payload.user, lastActivityAt: Date.now() }
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  window.localStorage.setItem('pamsimas.admin.token', payload.token)
  return session
}

export async function requestOtp(email: string): Promise<string> {
  if (appEnvironment.useMockApi) {
    return 'Modo de prueba: use el código 123456 para continuar.'
  }

  const response = await fetch(`${appEnvironment.apiBaseUrl}/auth/otp/request`, {
    body: JSON.stringify({ email }),
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    method: 'POST',
  })
  const payload = await response.json().catch(() => ({})) as { message?: string }
  if (!response.ok) throw new Error(payload.message ?? 'No se pudo enviar el código.')
  return payload.message ?? 'Si el correo está registrado, se envió el código.'
}

export async function resetPasswordWithOtp(email: string, code: string, password: string, passwordConfirmation: string): Promise<string> {
  if (appEnvironment.useMockApi) {
    if (code !== '123456') throw new Error('El código no es correcto. (Modo de prueba: use 123456)')
    if (password.length < 8) throw new Error('La nueva contraseña debe tener al menos 8 caracteres.')
    if (password !== passwordConfirmation) throw new Error('La confirmación de la nueva contraseña no coincide.')
    return 'Contraseña actualizada. Inicie sesión con la nueva contraseña.'
  }

  const response = await fetch(`${appEnvironment.apiBaseUrl}/auth/otp/reset`, {
    body: JSON.stringify({ code, email, password, password_confirmation: passwordConfirmation }),
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    method: 'POST',
  })
  const payload = await response.json().catch(() => ({})) as { message?: string }
  if (!response.ok) throw new Error(payload.message ?? 'No se pudo actualizar la contraseña.')
  return payload.message ?? 'Contraseña actualizada.'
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
