import { request as playwrightRequest, type APIRequestContext } from '@playwright/test'

/**
 * Cliente de la API para preparar datos y verificar resultados de la auditoría.
 * No es código de producción: vive en la carpeta de pruebas.
 */

export const API_URL = process.env.QA_API_URL ?? 'http://127.0.0.1:8000/api'
export const ADMIN_TEMP_PASS = process.env.QA_ADMIN_PASS ?? 'Prueba-2026'
/** Contraseña que deja el global-setup tras el cambio obligatorio. */
export const ADMIN_NEW_PASS = 'Admin-QA-2026'
/** Contraseña que usan los lectores de prueba tras su cambio obligatorio. */
export const LECTOR_NEW_PASS = 'Lector-QA-2026'

let contador = 0

export function unico(prefijo: string): string {
  contador += 1
  return `${prefijo}-${Date.now().toString(36)}-${contador}`
}

export function cedulaUnica(): string {
  return String(1_100_000_000 + ((Date.now() % 800_000_000) + contador * 7))
}

/** «Hoy» en Colombia (no en UTC): después de las 7 p. m. UTC ya es el día siguiente. */
export function hoyBogota(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })
}

/**
 * OJO: es la fecha UTC. Desde las 7 p. m. de Colombia ya es «mañana» y el servidor (que usa la hora de
 * Colombia) la rechaza como fecha futura. Para fechas que se envían al servidor use hoyBogota().
 */
export function hoyIso(): string {
  return new Date().toISOString().slice(0, 10)
}

/** Fecha ISO del día (America/Bogota no se necesita para estos cálculos simples). */
export function diasDesdeHoy(dias: number): string {
  // Desde «hoy» en Colombia (no en UTC), para que «mañana» sea mañana también para el servidor.
  const [a, m, d] = hoyBogota().split('-').map(Number)
  const fecha = new Date(Date.UTC(a, m - 1, d + dias))
  return fecha.toISOString().slice(0, 10)
}

type Respuesta = { status: number; json: Record<string, any> }

/** Token del administrador compartido entre instancias (T15: el ingreso está limitado). */
let adminTokenCompartido = ''

export class Api {
  private readonly contexto: APIRequestContext
  token = ''

  constructor(contexto: APIRequestContext) {
    this.contexto = contexto
  }

  async pedir(ruta: string, opciones: { metodo?: string; cuerpo?: unknown; cabeceras?: Record<string, string>; sinEsperarLimite?: boolean } = {}): Promise<Respuesta> {
    // El ingreso y el cambio de contraseña están limitados a 10 por minuto (protección real
    // contra quien adivina contraseñas, T15). La suite crea muchos lectores seguidos, así que
    // ante un 429 espera lo que indica el servidor y reintenta. A7 prueba el límite aparte.
    for (let intento = 0; ; intento += 1) {
      const resultado = await this.pedirUnaVez(ruta, opciones)
      const limitada = resultado.status === 429 && /^\/auth\/(login|change-password)/.test(ruta)
      if (!limitada || opciones.sinEsperarLimite || intento >= 3) return resultado
      const espera = Number(resultado.cabeceras['retry-after'] ?? '20')
      await new Promise((listo) => setTimeout(listo, (Number.isFinite(espera) ? espera : 20) * 1000 + 1000))
    }
  }

  private async pedirUnaVez(ruta: string, opciones: { metodo?: string; cuerpo?: unknown; cabeceras?: Record<string, string> }): Promise<Respuesta & { cabeceras: Record<string, string> }> {
    const respuesta = await this.contexto.fetch(`${API_URL}${ruta}`, {
      method: opciones.metodo ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(opciones.cuerpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
        // Los extremos idempotentes exigen la cabecera; se envía siempre.
        'Idempotency-Key': unico('qa'),
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        ...(opciones.cabeceras ?? {}),
      },
      data: opciones.cuerpo === undefined ? undefined : JSON.stringify(opciones.cuerpo),
    })
    const texto = await respuesta.text()
    let json: Record<string, any> = {}
    try {
      json = texto ? JSON.parse(texto) : {}
    } catch {
      json = { crudo: texto.slice(0, 300) }
    }
    return { status: respuesta.status(), json, cabeceras: respuesta.headers() }
  }

  /** Petición que DEBE salir bien; si no, lanza con el detalle. */
  async ok(ruta: string, opciones: { metodo?: string; cuerpo?: unknown } = {}): Promise<Record<string, any>> {
    const { status, json } = await this.pedir(ruta, opciones)
    if (status < 200 || status >= 300) {
      throw new Error(`API ${opciones.metodo ?? 'GET'} ${ruta} → ${status}: ${JSON.stringify(json).slice(0, 400)}`)
    }
    return json
  }

  async login(usuario: string, contrasena: string): Promise<Record<string, any>> {
    const resultado = await this.pedir('/auth/login', { metodo: 'POST', cuerpo: { login: usuario, password: contrasena } })
    if (resultado.status === 200) {
      this.token = resultado.json.token as string
    }
    return resultado.json
  }

  async loginAdmin(): Promise<void> {
    // El ingreso está limitado a 10 intentos por minuto (T15). Como todas las
    // suites corren en un mismo proceso, se reutiliza un único token de
    // administrador en vez de entrar en cada prueba.
    if (adminTokenCompartido) {
      this.token = adminTokenCompartido
      return
    }
    const { status, json } = await this.pedir('/auth/login', { metodo: 'POST', cuerpo: { login: 'admin', password: ADMIN_NEW_PASS } })
    if (status !== 200) {
      throw new Error(`No se pudo entrar como administrador (${status}): ${JSON.stringify(json).slice(0, 300)}`)
    }
    adminTokenCompartido = json.token as string
    this.token = adminTokenCompartido
  }

  /** Jerarquía sector → zona → manzana para las pruebas. */
  async crearZonas(sufijo: string): Promise<{ sectorId: number; zonaId: number; manzanaId: number }> {
    const sector = (await this.ok('/admin/regions', { metodo: 'POST', cuerpo: { name: `Sector QA ${sufijo}`, type: 'dusun' } })).data
    const zona = (await this.ok('/admin/regions', { metodo: 'POST', cuerpo: { name: `Zona QA ${sufijo}`, code: `Zona QA ${sufijo}`, type: 'rw', parent_id: sector.id } })).data
    const manzana = (await this.ok('/admin/regions', { metodo: 'POST', cuerpo: { name: `Manzana QA ${sufijo}`, code: `Manzana QA ${sufijo}`, kampung: 'Barrio QA', type: 'rt', parent_id: zona.id } })).data
    return { sectorId: sector.id as number, zonaId: zona.id as number, manzanaId: manzana.id as number }
  }

  /** Crea un lector y devuelve su contraseña temporal y su token listo (cambio obligatorio hecho). */
  async crearLector(sufijo: string, manzanaId: number): Promise<{ id: number; usuario: string; token: string }> {
    const usuario = `lector_${sufijo.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 28)}`
    const creado = await this.ok('/admin/officers', {
      metodo: 'POST',
      cuerpo: { name: `Lector QA ${sufijo}`, phone: `300${String(1000000 + (Date.now() % 8000000)).slice(0, 7)}`, username: usuario, status: 'aktif', region_ids: [manzanaId] },
    })
    const temporal = creado.temporary_password as string
    const id = (creado.data?.id ?? creado.id) as number
    if (!temporal) throw new Error('El lector nuevo no recibió contraseña temporal')
    // El celular no debe servir como contraseña (R8): se comprueba en la suite A.
    const tokenAdmin = this.token
    const sesion = await this.pedir('/auth/login', { metodo: 'POST', cuerpo: { login: usuario, password: temporal } })
    if (sesion.status !== 200) throw new Error(`Login lector con contraseña temporal falló: ${sesion.status}`)
    this.token = sesion.json.token as string
    await this.ok('/auth/change-password', { metodo: 'POST', cuerpo: { current_password: temporal, password: LECTOR_NEW_PASS, password_confirmation: LECTOR_NEW_PASS } })
    const tokenLector = this.token
    this.token = tokenAdmin
    return { id, usuario, token: tokenLector }
  }

  async crearSuscriptor(cuerpo: Record<string, unknown>): Promise<Record<string, any>> {
    const respuesta = await this.ok('/admin/customers', { metodo: 'POST', cuerpo })
    return respuesta.data ?? respuesta
  }

  /** Registra una lectura como lector (token de lector activo). */
  async registrarLectura(tokenLector: string, cuerpo: Record<string, unknown>): Promise<void> {
    const adminToken = this.token
    this.token = tokenLector
    await this.ok('/petugas/meter-readings', { metodo: 'POST', cuerpo })
    this.token = adminToken
  }

  /**
   * Lectura enviada como la manda el celular al sincronizar (con client_uuid). Es el único
   * camino que crea un CONFLICTO cuando ya hay lectura del mes; la ruta directa la rechaza
   * con 422 («ya fue registrada»), que es lo correcto para un registro en línea.
   */
  async sincronizarLectura(tokenLector: string, cuerpo: Record<string, unknown>): Promise<Record<string, any>> {
    const adminToken = this.token
    this.token = tokenLector
    try {
      const respuesta = await this.ok('/petugas/meter-readings/sync', { metodo: 'POST', cuerpo: { readings: [{ client_uuid: crypto.randomUUID(), ...cuerpo }] } })
      return (respuesta.results as Record<string, any>[])[0]
    } finally {
      this.token = adminToken
    }
  }

  /** La lista viene por páginas (máx. 100): con muchos datos hay que filtrar por lector. */
  async recibos(periodo: string, officerId?: number): Promise<Record<string, any>[]> {
    const respuesta = await this.ok(`/admin/receipts?period=${periodo}&per_page=100${officerId ? `&officer_id=${officerId}` : ''}`)
    return respuesta.data as Record<string, any>[]
  }

  async imprimirRecibos(periodo: string, receiptIds: number[], officerId?: number): Promise<Record<string, any>> {
    return this.ok('/admin/receipts/batches', { metodo: 'POST', cuerpo: { officer_id: officerId, period: periodo, receipt_ids: receiptIds } })
  }

  async facturasPendientes(busqueda = ''): Promise<Record<string, any>[]> {
    const respuesta = await this.ok(`/admin/payments/payable${busqueda ? `?search=${encodeURIComponent(busqueda)}` : ''}`)
    return respuesta.data as Record<string, any>[]
  }

  async registrarPago(cuerpo: Record<string, unknown>): Promise<Record<string, any>> {
    const respuesta = await this.ok('/admin/payments', { metodo: 'POST', cuerpo })
    return (respuesta.data ?? respuesta) as Record<string, any>
  }

  async anularPago(pagoId: number, motivo: string): Promise<void> {
    await this.ok(`/admin/payments/${pagoId}/void`, { metodo: 'POST', cuerpo: { reason: motivo } })
  }

  async cuentasCaja(): Promise<Record<string, any>[]> {
    const respuesta = await this.ok('/admin/cash-accounts')
    return respuesta.data as Record<string, any>[]
  }

  async crearGasto(cuentaCajaId: number, valor: number): Promise<Record<string, any>> {
    const respuesta = await this.ok('/admin/expenses', {
      metodo: 'POST',
      cuerpo: {
        amount: valor,
        cash_account_id: cuentaCajaId,
        category: 'Mantenimiento',
        description: `Gasto de prueba ${unico('g')}`,
        expense_date: hoyBogota(), // con hoyIso() fallaba después de las 7 p. m. (fecha UTC = mañana)
        is_public: true,
        payment_method: 'cash',
      },
    })
    return (respuesta.data ?? respuesta) as Record<string, any>
  }

  async registrarGasto(gastoId: number): Promise<void> {
    await this.ok(`/admin/expenses/${gastoId}/post`, { metodo: 'POST', cuerpo: { note: 'Registrado por la auditoría.' } })
  }

  async anularGasto(gastoId: number, motivo: string): Promise<void> {
    await this.ok(`/admin/expenses/${gastoId}/void`, { metodo: 'POST', cuerpo: { reason: motivo } })
  }

  async informeMensual(periodo: string): Promise<Record<string, any>> {
    const respuesta = await this.ok(`/admin/reports/monthly?period=${periodo}`)
    return respuesta.data as Record<string, any>
  }

  async guardarInforme(periodo: string): Promise<void> {
    await this.ok('/admin/reports', { metodo: 'POST', cuerpo: { period: periodo } })
  }

  /** Autorización de datos tomada por el lector (Ley 1581). */
  async autorizarDatos(tokenLector: string, cuerpo: Record<string, unknown>): Promise<{ status: number; json: Record<string, any> }> {
    const adminToken = this.token
    this.token = tokenLector
    const respuesta = await this.pedir('/petugas/consents', { metodo: 'POST', cuerpo })
    this.token = adminToken
    return respuesta
  }

  async retirarConsentimiento(codigoSuscriptor: string): Promise<void> {
    await this.ok(`/admin/customers/${codigoSuscriptor}/consent`, { metodo: 'DELETE' })
  }

  async conflictos(): Promise<Record<string, any>[]> {
    const respuesta = await this.ok('/admin/meter-reading-conflicts')
    return respuesta.data as Record<string, any>[]
  }

  async resolverConflicto(id: number, accion: 'accept' | 'discard'): Promise<void> {
    await this.ok(`/admin/meter-reading-conflicts/${id}/${accion}`, { metodo: 'POST', cuerpo: {} })
  }

  async corregirLectura(lecturaId: number, anterior: number, actual: number): Promise<void> {
    await this.ok(`/admin/meter-readings/${lecturaId}`, { metodo: 'PATCH', cuerpo: { current_meter: actual, previous_meter: anterior } })
  }

  async transparenciaPublica(): Promise<Record<string, any>> {
    return this.ok('/publik/transparency')
  }

  async resumenPublico(): Promise<Record<string, any>> {
    return this.ok('/publik/summary')
  }

  async cerrar(): Promise<void> {
    await this.contexto.dispose()
  }
}

/** Crea un cliente de API nuevo (sin token). */
export async function nuevaApi(): Promise<Api> {
  return new Api(await playwrightRequest.newContext({ baseURL: API_URL }))
}
