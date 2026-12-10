// Servidor de licencias de UndreoCol (Cloudflare Workers + D1).
//
//  Para los PC de los acueductos (JSON):
//    POST /api/activar   { correo, contrasena, instalacion, equipo }  → licencia atada a ese PC (+ túnel, si lo tiene)
//    POST /api/renovar   { instalacion, secreto, tunel_id }           → licencia con la fecha actual (+ túnel)
//    POST /api/latido    { instalacion, secreto, salud, uso }         → «sigo vivo» cada 10 min (panel en vivo)
//    GET  /api/salud
//  Para el proveedor (panel web en /panel, con usuario y contraseña).
import QRCode from 'qrcode'
import { aleatorio, b64u, claveTemporal, codigosEmergencia, firmarLicencia, hashClave, secretoTotp, sha256Hex, verificarClave, verificarTotp } from './cripto.js'
import { Centro } from './centro.js'
import { FallaTunel, configurado as tunelConfigurado, crearTunel, quitarTunel, tokenTunel, urlPublica, validarSub } from './tunel.js'
import { paginaAcueducto, paginaCodigosEmergencia, paginaCredenciales, paginaEntrar, paginaLista, paginaMiClave, paginaNuevo, paginaRespaldos, paginaSeguridad, paginaVerificar } from './panel.js'

export { Centro }

const ZONA = 'America/Bogota'
const DIAS_SESION_HORAS = 12

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    try {
      if (url.pathname === '/api/salud') return json({ estado: 'ok' })
      if (url.pathname === '/api/activar' && request.method === 'POST') return await activar(request, env)
      if (url.pathname === '/api/renovar' && request.method === 'POST') return await renovar(request, env)
      if (url.pathname === '/api/latido' && request.method === 'POST') return await latido(request, env)
      if (url.pathname === '/' ) return Response.redirect(new URL('/panel', url), 302)
      if (url.pathname.startsWith('/panel')) return await panel(request, env, url)
      return json({ mensaje: 'No encontrado.' }, 404)
    } catch (error) {
      console.error(error)
      return json({ mensaje: 'Error interno del servidor de licencias.' }, 500)
    }
  },
  // Tarea programada (wrangler.toml → [triggers]): copia semanal de la base del panel.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(respaldarBase(env, 'semanal'))
  },
}

// ---------------------------------------------------------------- copia de la base del panel

const TABLAS_RESPALDO = ['administradores', 'acueductos', 'instalaciones', 'eventos']
const RESPALDOS_A_CONSERVAR = 12

/** Copia de todas las tablas (sin sesiones ni intentos) en el almacén KV RESPALDOS. */
export async function respaldarBase(env, motivo) {
  if (!env.RESPALDOS) return null
  const datos = { version: 1, fecha: new Date().toISOString(), motivo, tablas: {} }
  for (const t of TABLAS_RESPALDO) datos.tablas[t] = (await env.DB.prepare(`SELECT * FROM ${t}`).all()).results
  const clave = `respaldo/${datos.fecha}`
  await env.RESPALDOS.put(clave, JSON.stringify(datos), { metadata: { motivo, acueductos: datos.tablas.acueductos.length } })
  const { keys } = await env.RESPALDOS.list({ prefix: 'respaldo/' })
  const sobran = keys.map((k) => k.name).sort().reverse().slice(RESPALDOS_A_CONSERVAR)
  for (const k of sobran) await env.RESPALDOS.delete(k)
  return clave
}

// ---------------------------------------------------------------- utilidades

function json(datos, estado = 200) {
  return new Response(JSON.stringify(datos), { status: estado, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })
}

function html(cuerpo, estado = 200, extra = {}) {
  return new Response(cuerpo, {
    status: estado,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-frame-options': 'DENY',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      ...extra,
    },
  })
}

export function hoy() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

/** Suma meses a una fecha AAAA-MM-DD (el 31 pasa al último día del mes si no existe). */
export function sumarMeses(fecha, meses) {
  const [a, m, d] = fecha.split('-').map(Number)
  const total = a * 12 + (m - 1) + meses
  const anio = Math.floor(total / 12)
  const mes = total % 12
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate()
  return `${anio}-${String(mes + 1).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`
}

function ip(request) {
  return request.headers.get('cf-connecting-ip') || 'local'
}

/** Cuenta un intento; devuelve true si se pasó del límite (por clave, en ventanas de 15 min). */
async function demasiadosIntentos(env, clave, limite) {
  const ventana = String(Math.floor(Date.now() / (15 * 60 * 1000)))
  await env.DB.prepare('INSERT INTO intentos (clave, ventana, cuenta) VALUES (?, ?, 1) ON CONFLICT(clave, ventana) DO UPDATE SET cuenta = cuenta + 1').bind(clave, ventana).run()
  const fila = await env.DB.prepare('SELECT cuenta FROM intentos WHERE clave = ? AND ventana = ?').bind(clave, ventana).first()
  return (fila?.cuenta ?? 0) > limite
}

async function evento(env, acueductoId, tipo, detalle) {
  await env.DB.prepare('INSERT INTO eventos (acueducto_id, tipo, detalle) VALUES (?, ?, ?)').bind(acueductoId, tipo, detalle ?? null).run()
  // Aviso a los paneles abiertos (si falla, el historial ya quedó guardado).
  try { await centro(env).fetch('https://centro/evento', { method: 'POST', body: JSON.stringify({ tipo, a: acueductoId, detalle: detalle ?? null }) }) } catch { /* sin panel en vivo */ }
}

/** El único «Centro de control» en vivo (Durable Object). */
function centro(env) {
  return env.CENTRO.get(env.CENTRO.idFromName('centro'))
}

async function leerJson(request) {
  try { return await request.json() } catch { return {} }
}

async function licenciaPara(env, acueducto, instalacionHash) {
  return firmarLicencia({
    v: 1,
    id: b64u(aleatorio(6)),
    acueducto: acueducto.nombre,
    nit: acueducto.nit || null,
    correo: acueducto.correo,
    emitida: hoy(),
    vence: acueducto.vence,
    inst: instalacionHash.slice(0, 32),   // la licencia solo sirve en este PC
  }, env.LLAVE_PRIVADA)
}

// ---------------------------------------------------------------- túnel de Cloudflare (acceso por datos móviles)

/**
 * Lo que el servidor le dice al PC sobre su túnel. El token (secreto) solo viaja cuando el PC no
 * tiene el de ESTE túnel (idConocido distinto) y solo por activar/renovar, que ya autentican al PC.
 *   { activo: false }                     → el PC no debe tener túnel (lo quita si lo tenía)
 *   { activo: true, url, id }             → ya tiene el vigente
 *   { activo: true, url, id, token }      → debe instalar/actualizar el servicio con este token
 *   { pendiente: true }                   → no se pudo pedir el token ahora: que no cambie nada
 */
async function estadoTunel(env, acueducto, idConocido) {
  if (!acueducto.tunel_sub || !acueducto.tunel_id || acueducto.estado !== 'activo') return { activo: false }
  const t = { activo: true, url: urlPublica(env, acueducto.tunel_sub), id: acueducto.tunel_id }
  if (idConocido === acueducto.tunel_id) return t
  try {
    t.token = await tokenTunel(env, acueducto.tunel_id)
  } catch (error) {
    console.error('tunel-token:', error.message)   // el mensaje nunca lleva el token
    return { pendiente: true }
  }
  return t
}

// ---------------------------------------------------------------- API de los PC

async function activar(request, env) {
  const { correo, contrasena, instalacion, equipo, salud, uso } = await leerJson(request)
  const correoN = String(correo || '').trim().toLowerCase()
  if (!correoN || !contrasena || !/^[A-Za-z0-9-]{16,80}$/.test(String(instalacion || ''))) {
    return json({ mensaje: 'Faltan el correo, la contraseña o el identificador del PC.' }, 422)
  }
  if (await demasiadosIntentos(env, 'activar-ip:' + ip(request), 30) || await demasiadosIntentos(env, 'activar-correo:' + correoN, 8)) {
    return json({ mensaje: 'Demasiados intentos. Espere 15 minutos y vuelva a intentar.' }, 429)
  }
  const acueducto = await env.DB.prepare('SELECT * FROM acueductos WHERE correo = ?').bind(correoN).first()
  // Mismo mensaje si el correo no existe o la contraseña no coincide (no revela qué correos hay).
  if (!acueducto || !(await verificarClave(String(contrasena), acueducto.clave_hash))) {
    return json({ mensaje: 'El correo o la contraseña no son correctos.' }, 401)
  }
  // La contraseña sirve hasta 24 horas después de su primer uso (reintentos de instalación).
  // Así, un mensaje viejo de WhatsApp no sirve para entrar ni para cambiar la contraseña del sistema.
  if (acueducto.clave_usada && Date.parse(acueducto.clave_usada.replace(' ', 'T') + 'Z') < Date.now() - 24 * 3600 * 1000) {
    await evento(env, acueducto.id, 'activacion-rechazada', 'contraseña ya usada')
    return json({ mensaje: 'Esa contraseña ya se usó. Pídale una contraseña nueva a Mateo Castro.' }, 401)
  }
  if (acueducto.estado !== 'activo') {
    await evento(env, acueducto.id, 'activacion-rechazada', 'cuenta suspendida')
    return json({ mensaje: 'La cuenta de este acueducto está suspendida. Comuníquese con Mateo Castro.' }, 403)
  }
  const instHash = await sha256Hex(String(instalacion))
  const secreto = b64u(aleatorio(32))
  const secretoHash = await sha256Hex(secreto)
  const existente = await env.DB.prepare('SELECT * FROM instalaciones WHERE acueducto_id = ? AND instalacion_hash = ? AND activa = 1').bind(acueducto.id, instHash).first()
  if (existente) {
    // El mismo PC se vuelve a activar (por ejemplo, tras reinstalar): se renueva su secreto.
    await env.DB.prepare("UPDATE instalaciones SET secreto_hash = ?, equipo = ?, ultima_conexion = datetime('now') WHERE id = ?").bind(secretoHash, String(equipo || '').slice(0, 80), existente.id).run()
  } else {
    const activas = await env.DB.prepare('SELECT COUNT(*) AS n FROM instalaciones WHERE acueducto_id = ? AND activa = 1').bind(acueducto.id).first()
    if ((activas?.n ?? 0) >= acueducto.max_instalaciones) {
      await evento(env, acueducto.id, 'activacion-rechazada', 'ya activa en otro PC: ' + String(equipo || ''))
      return json({ mensaje: 'Esta cuenta ya está activa en otro PC. Para pasarla a este PC, comuníquese con Mateo Castro.' }, 409)
    }
    await env.DB.prepare("INSERT INTO instalaciones (acueducto_id, instalacion_hash, secreto_hash, equipo, ultima_conexion) VALUES (?, ?, ?, ?, datetime('now'))").bind(acueducto.id, instHash, secretoHash, String(equipo || '').slice(0, 80)).run()
  }
  const instFila = await env.DB.prepare('SELECT id FROM instalaciones WHERE acueducto_id = ? AND instalacion_hash = ? AND activa = 1').bind(acueducto.id, instHash).first()
  if (instFila) await guardarSalud(env, instFila.id, salud, uso)
  if (!acueducto.clave_usada) await env.DB.prepare("UPDATE acueductos SET clave_usada = datetime('now') WHERE id = ?").bind(acueducto.id).run()
  await evento(env, acueducto.id, 'activacion', String(equipo || ''))
  return json({
    licencia: await licenciaPara(env, acueducto, instHash),
    secreto,
    acueducto: acueducto.nombre,
    correo: acueducto.correo,
    vence: acueducto.vence,
    clave_temporal: Boolean(acueducto.clave_temporal),
    tunel: await estadoTunel(env, acueducto, null),
  })
}

/**
 * Salud técnica que manda el PC (versión, copias, disco). Se limpia todo: textos cortos,
 * fechas ISO y números; nada de datos de suscriptores.
 */
function limpiarSalud(salud) {
  if (!salud || typeof salud !== 'object') return null
  const fecha = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(v) ? v.slice(0, 25) : null)
  const copias = {}
  if (salud.copias && typeof salud.copias === 'object') {
    for (const [destino, c] of Object.entries(salud.copias).slice(0, 4)) {
      if (!/^[a-z0-9]{1,10}$/.test(destino) || !c || typeof c !== 'object') continue
      copias[destino] = { ok: Boolean(c.ok), ultimo_ok: fecha(c.ultimo_ok) }
    }
  }
  const fechas = Object.values(copias).map((c) => c.ultimo_ok).filter(Boolean).sort()
  return {
    version: typeof salud.version === 'string' ? salud.version.slice(0, 60) : null,
    ultima_copia: fechas.at(-1) || null,
    copias: JSON.stringify(copias),
    disco_gb: Number.isFinite(Number(salud.disco_gb)) ? Math.round(Number(salud.disco_gb) * 10) / 10 : null,
  }
}

/** Conteos agregados del acueducto (nunca nombres ni datos de suscriptores). */
function limpiarUso(uso) {
  if (!uso || typeof uso !== 'object') return null
  const n = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.min(Math.round(Number(v)), 10_000_000) : null)
  return { suscriptores: n(uso.suscriptores), lectores: n(uso.lectores), lecturas_mes: n(uso.lecturas_mes) }
}

async function guardarSalud(env, instId, salud, uso = null) {
  const s = limpiarSalud(salud)
  if (!s) return
  const u = limpiarUso(uso)
  await env.DB.prepare("UPDATE instalaciones SET version = ?, ultima_copia = ?, copias = ?, disco_gb = ?, uso = COALESCE(?, uso), reportado = datetime('now') WHERE id = ?")
    .bind(s.version, s.ultima_copia, s.copias, s.disco_gb, u ? JSON.stringify(u) : null, instId).run()
}

/**
 * Latido del PC (cada 10 minutos): «sigo vivo» + salud + uso. Es lo que mueve el panel en vivo.
 * Cuesta una lectura de D1 y una llamada al Centro; D1 solo se escribe si algo cambió o cada 6 horas.
 */
async function latido(request, env) {
  const { instalacion, secreto, salud, uso } = await leerJson(request)
  if (!instalacion || !secreto) return json({ mensaje: 'Faltan datos.' }, 422)
  const instHash = await sha256Hex(String(instalacion))
  const fila = await env.DB.prepare('SELECT i.id AS inst_id, i.secreto_hash, a.id AS acueducto_id, a.estado, a.tunel_id FROM instalaciones i JOIN acueductos a ON a.id = i.acueducto_id WHERE i.instalacion_hash = ? AND i.activa = 1').bind(instHash).first()
  if (!fila || fila.secreto_hash !== (await sha256Hex(String(secreto)))) {
    return json({ mensaje: 'Este PC no está activado (o la licencia se pasó a otro PC).' }, 401)
  }
  const s = limpiarSalud(salud) ?? { version: null, ultima_copia: null, copias: '{}', disco_gb: null }
  const u = limpiarUso(uso)
  const estado = { v: s.version, uc: s.ultima_copia, cp: s.copias, d: s.disco_gb, u: u ? JSON.stringify(u) : null }
  const r = await (await centro(env).fetch('https://centro/latido', { method: 'POST', body: JSON.stringify({ inst: fila.inst_id, acueducto: fila.acueducto_id, estado }) })).json()
  if (r.persistir) {
    await env.DB.prepare("UPDATE instalaciones SET version = ?, ultima_copia = ?, copias = ?, disco_gb = ?, uso = COALESCE(?, uso), ultima_conexion = datetime('now'), reportado = datetime('now') WHERE id = ?")
      .bind(s.version, s.ultima_copia, s.copias, s.disco_gb, estado.u, fila.inst_id).run()
  }
  // tunel_id: si no coincide con el del PC, el PC renueva enseguida y recibe el túnel nuevo (o la orden de quitarlo).
  return json({ ok: true, siguiente_segundos: 600, cuenta: fila.estado, tunel_id: fila.estado === 'activo' ? (fila.tunel_id || null) : null })
}

async function renovar(request, env) {
  const { instalacion, secreto, salud, uso, tunel_id: tunelConocido } = await leerJson(request)
  if (!instalacion || !secreto) return json({ mensaje: 'Faltan datos.' }, 422)
  if (await demasiadosIntentos(env, 'renovar-ip:' + ip(request), 60)) return json({ mensaje: 'Demasiados intentos.' }, 429)
  const instHash = await sha256Hex(String(instalacion))
  const fila = await env.DB.prepare('SELECT i.id AS inst_id, i.secreto_hash, a.* FROM instalaciones i JOIN acueductos a ON a.id = i.acueducto_id WHERE i.instalacion_hash = ? AND i.activa = 1').bind(instHash).first()
  if (!fila || fila.secreto_hash !== (await sha256Hex(String(secreto)))) {
    return json({ mensaje: 'Este PC no está activado (o la licencia se pasó a otro PC). Actívelo con el correo y la contraseña del acueducto.' }, 401)
  }
  await env.DB.prepare("UPDATE instalaciones SET ultima_conexion = datetime('now') WHERE id = ?").bind(fila.inst_id).run()
  await guardarSalud(env, fila.inst_id, salud, uso)
  if (fila.estado !== 'activo') return json({ estado: 'suspendido', mensaje: 'La cuenta está suspendida. Comuníquese con Mateo Castro.' }, 403)
  return json({ licencia: await licenciaPara(env, fila, instHash), vence: fila.vence, acueducto: fila.nombre, tunel: await estadoTunel(env, fila, typeof tunelConocido === 'string' ? tunelConocido : null) })
}

// ---------------------------------------------------------------- panel del proveedor

/** Acueductos (D1) + estado en vivo (Centro). Lo que dibuja el panel y lo que recibe por WebSocket. */
async function modeloPanel(env) {
  const { results } = await env.DB.prepare(`
    SELECT a.id, a.nombre, a.nit, a.correo, a.vence, a.estado, a.clave_usada,
           i.id AS inst_id, i.equipo, i.ultima_conexion, i.version, i.ultima_copia, i.copias, i.disco_gb, i.uso, i.reportado
    FROM acueductos a LEFT JOIN instalaciones i ON i.id = (SELECT id FROM instalaciones WHERE acueducto_id = a.id AND activa = 1 ORDER BY id DESC LIMIT 1)
    ORDER BY a.vence ASC`).all()
  let vivo = {}
  let ahora = Date.now()
  try {
    const r = await (await centro(env).fetch('https://centro/instantanea')).json()
    vivo = r.vivo
    ahora = r.ahora
  } catch { /* sin estado en vivo: se muestra lo guardado en D1 */ }
  return { hoy: hoy(), ahora, acueductos: results, vivo }
}

function tokenSesion(request) {
  return /(?:^|;\s*)sesion=([A-Za-z0-9_-]+)/.exec(request.headers.get('cookie') || '')?.[1]
}

async function adminActual(request, env) {
  const token = tokenSesion(request)
  if (!token) return null
  const fila = await env.DB.prepare("SELECT a.id, a.usuario, a.totp_activo, s.verificada FROM sesiones s JOIN administradores a ON a.id = s.admin_id WHERE s.token_hash = ? AND s.vence > datetime('now')").bind(await sha256Hex(token)).first()
  return fila || null
}

function nombreCuenta(url, usuario) {
  return `UndreoCol licencias (${usuario})`
}

function mismoOrigen(request, url) {
  // Protección CSRF: los formularios del panel solo se aceptan desde el propio panel.
  const origen = request.headers.get('origin')
  return !origen || origen === url.origin
}

async function formulario(request) {
  // Los botones sin campos (p. ej. «Pasar a un PC nuevo») mandan el cuerpo vacío.
  try {
    const datos = await request.formData()
    return Object.fromEntries([...datos.entries()].map(([k, v]) => [k, String(v).trim()]))
  } catch {
    return {}
  }
}

async function panel(request, env, url) {
  const segura = url.protocol === 'https:'
  if (request.method === 'POST' && !mismoOrigen(request, url)) return html('Solicitud rechazada.', 403)

  if (url.pathname === '/panel/entrar' && request.method === 'POST') {
    const { usuario, contrasena } = await formulario(request)
    if (await demasiadosIntentos(env, 'panel-ip:' + ip(request), 10)) return html(paginaEntrar('Demasiados intentos. Espere 15 minutos.'), 429)
    const admin = await env.DB.prepare('SELECT * FROM administradores WHERE usuario = ?').bind(usuario || '').first()
    if (!admin || !(await verificarClave(contrasena || '', admin.clave_hash))) return html(paginaEntrar('Usuario o contraseña incorrectos.'), 401)
    const token = b64u(aleatorio(32))
    // Con la verificación en dos pasos activa, la sesión queda pendiente hasta escribir el código.
    const pendiente = admin.totp_activo ? 1 : 0
    const horas = pendiente ? 0.25 : DIAS_SESION_HORAS
    await env.DB.prepare(`INSERT INTO sesiones (token_hash, admin_id, vence, verificada) VALUES (?, ?, datetime('now', '+${Math.round(horas * 60)} minutes'), ?)`).bind(await sha256Hex(token), admin.id, pendiente ? 0 : 1).run()
    await env.DB.prepare("DELETE FROM sesiones WHERE vence < datetime('now')").run()
    return new Response(null, { status: 303, headers: { location: pendiente ? '/panel/verificar' : '/panel', 'set-cookie': `sesion=${token}; Path=/panel; HttpOnly; SameSite=Strict; Max-Age=${DIAS_SESION_HORAS * 3600}${segura ? '; Secure' : ''}` } })
  }

  const admin = await adminActual(request, env)
  if (!admin) return html(paginaEntrar(), url.pathname === '/panel' ? 200 : 401)

  // Segundo paso: el código de la app del celular (o un código de emergencia).
  if (!admin.verificada) {
    if (url.pathname === '/panel/salir') { /* se permite salir */ }
    else if (url.pathname !== '/panel/verificar') return Response.redirect(new URL('/panel/verificar', url), 303)
    else if (request.method === 'GET') return html(paginaVerificar())
    else {
      if (await demasiadosIntentos(env, 'verificar:' + admin.id, 6)) return html(paginaVerificar('Demasiados intentos. Espere 15 minutos.'), 429)
      const { codigo } = await formulario(request)
      const fila = await env.DB.prepare('SELECT * FROM administradores WHERE id = ?').bind(admin.id).first()
      let valido = false
      const paso = await verificarTotp(fila.totp_secreto, codigo, fila.totp_ultimo)
      if (paso !== null) {
        await env.DB.prepare('UPDATE administradores SET totp_ultimo = ? WHERE id = ?').bind(paso, admin.id).run()
        valido = true
      } else if (/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/i.test(codigo || '')) {
        const limpio = codigo.toUpperCase().replace('-', '')
        const hashes = JSON.parse(fila.codigos_emergencia || '[]')
        const h = await sha256Hex('emergencia:' + limpio.slice(0, 4) + '-' + limpio.slice(4))
        if (hashes.includes(h)) {
          await env.DB.prepare('UPDATE administradores SET codigos_emergencia = ? WHERE id = ?').bind(JSON.stringify(hashes.filter((x) => x !== h)), admin.id).run()
          valido = true
        }
      }
      if (!valido) return html(paginaVerificar('Código incorrecto o vencido. Escriba el que muestra ahora la app.'), 401)
      await env.DB.prepare(`UPDATE sesiones SET verificada = 1, vence = datetime('now', '+${DIAS_SESION_HORAS} hours') WHERE token_hash = ?`).bind(await sha256Hex(tokenSesion(request))).run()
      return Response.redirect(new URL('/panel', url), 303)
    }
  }

  if (url.pathname === '/panel/seguridad') {
    const fila = await env.DB.prepare('SELECT * FROM administradores WHERE id = ?').bind(admin.id).first()
    const f = request.method === 'POST' ? await formulario(request) : {}
    if (request.method === 'POST' && await demasiadosIntentos(env, 'seguridad:' + admin.id, 10)) return html('Demasiados intentos. Espere 15 minutos.', 429)
    if (!fila.totp_activo) {
      let secreto = fila.totp_secreto
      if (!secreto) {
        secreto = secretoTotp()
        await env.DB.prepare('UPDATE administradores SET totp_secreto = ? WHERE id = ?').bind(secreto, admin.id).run()
      }
      const uri = `otpauth://totp/${encodeURIComponent(nombreCuenta(url, admin.usuario))}?secret=${secreto}&issuer=UndreoCol&algorithm=SHA1&digits=6&period=30`
      const qr = await QRCode.toString(uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })
      if (request.method === 'POST' && f.accion === 'activar') {
        const paso = await verificarTotp(secreto, f.codigo, 0)
        if (paso === null) return html(paginaSeguridad({ activo: false, qr, secreto, error: 'Ese código no coincide. Revise la hora del celular y escriba el código que muestra ahora.' }), 422)
        const codigos = codigosEmergencia()
        const hashes = await Promise.all(codigos.map((c) => sha256Hex('emergencia:' + c)))
        await env.DB.prepare('UPDATE administradores SET totp_activo = 1, totp_ultimo = ?, codigos_emergencia = ? WHERE id = ?').bind(paso, JSON.stringify(hashes), admin.id).run()
        // Las demás sesiones abiertas (sin el segundo paso) se cierran.
        await env.DB.prepare('DELETE FROM sesiones WHERE admin_id = ? AND token_hash <> ?').bind(admin.id, await sha256Hex(tokenSesion(request))).run()
        return html(paginaCodigosEmergencia(codigos, true))
      }
      return html(paginaSeguridad({ activo: false, qr, secreto }))
    }
    const restantes = JSON.parse(fila.codigos_emergencia || '[]').length
    if (request.method === 'POST') {
      const paso = await verificarTotp(fila.totp_secreto, f.codigo, fila.totp_ultimo)
      if (paso === null) return html(paginaSeguridad({ activo: true, restantes, error: 'Código incorrecto: escriba el que muestra ahora la app.' }), 422)
      await env.DB.prepare('UPDATE administradores SET totp_ultimo = ? WHERE id = ?').bind(paso, admin.id).run()
      if (f.accion === 'codigos') {
        const codigos = codigosEmergencia()
        const hashes = await Promise.all(codigos.map((c) => sha256Hex('emergencia:' + c)))
        await env.DB.prepare('UPDATE administradores SET codigos_emergencia = ? WHERE id = ?').bind(JSON.stringify(hashes), admin.id).run()
        return html(paginaCodigosEmergencia(codigos, false))
      }
      if (f.accion === 'desactivar') {
        await env.DB.prepare('UPDATE administradores SET totp_activo = 0, totp_secreto = NULL, codigos_emergencia = NULL WHERE id = ?').bind(admin.id).run()
        return Response.redirect(new URL('/panel?aviso=' + encodeURIComponent('Verificación en dos pasos desactivada.'), url), 303)
      }
    }
    return html(paginaSeguridad({ activo: true, restantes }))
  }

  if (url.pathname === '/panel/respaldos') {
    if (request.method === 'POST') {
      const clave = await respaldarBase(env, 'a mano')
      return Response.redirect(new URL('/panel/respaldos' + (clave ? '' : '?sin=1'), url), 303)
    }
    const descargar = url.searchParams.get('descargar')
    if (descargar && env.RESPALDOS && /^respaldo\/[0-9TZ:.\-]+$/.test(descargar)) {
      const cuerpo = await env.RESPALDOS.get(descargar)
      if (!cuerpo) return html('No existe esa copia.', 404)
      return new Response(cuerpo, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="undreocol-panel-${descargar.slice(9, 19)}.json"` } })
    }
    const lista = env.RESPALDOS ? (await env.RESPALDOS.list({ prefix: 'respaldo/' })).keys.map((k) => ({ clave: k.name, ...(k.metadata || {}) })).sort((a, b) => (a.clave < b.clave ? 1 : -1)) : null
    return html(paginaRespaldos(lista))
  }

  if (url.pathname === '/panel/salir' && request.method === 'POST') {
    const token = /(?:^|;\s*)sesion=([A-Za-z0-9_-]+)/.exec(request.headers.get('cookie') || '')?.[1]
    if (token) await env.DB.prepare('DELETE FROM sesiones WHERE token_hash = ?').bind(await sha256Hex(token)).run()
    return new Response(null, { status: 303, headers: { location: '/panel', 'set-cookie': `sesion=; Path=/panel; HttpOnly; SameSite=Strict; Max-Age=0${segura ? '; Secure' : ''}` } })
  }

  if (url.pathname === '/panel/mi-clave') {
    if (request.method === 'GET') return html(paginaMiClave())
    const f = await formulario(request)
    const fila = await env.DB.prepare('SELECT * FROM administradores WHERE id = ?').bind(admin.id).first()
    if (await demasiadosIntentos(env, 'mi-clave:' + admin.id, 5)) return html(paginaMiClave('Demasiados intentos. Espere 15 minutos.'), 429)
    if (!(await verificarClave(f.actual || '', fila.clave_hash))) return html(paginaMiClave('La contraseña actual no es correcta.'), 422)
    if ((f.nueva || '').length < 12) return html(paginaMiClave('La contraseña nueva debe tener al menos 12 caracteres.'), 422)
    if (f.nueva !== f.repetir) return html(paginaMiClave('La contraseña nueva y su repetición no coinciden.'), 422)
    if (f.nueva === f.actual) return html(paginaMiClave('La contraseña nueva debe ser distinta de la actual.'), 422)
    await env.DB.prepare('UPDATE administradores SET clave_hash = ? WHERE id = ?').bind(await hashClave(f.nueva), admin.id).run()
    // Se cierran las demás sesiones abiertas (otros navegadores); esta sigue.
    await env.DB.prepare('DELETE FROM sesiones WHERE admin_id = ? AND token_hash <> ?').bind(admin.id, await sha256Hex(tokenSesion(request) || '')).run()
    return new Response(null, { status: 303, headers: { location: '/panel?aviso=' + encodeURIComponent('Contraseña cambiada. Las demás sesiones abiertas se cerraron.') } })
  }

  // Lista de acueductos: la dibuja el navegador con estos datos y se mantiene al día por WebSocket.
  if (url.pathname === '/panel/estado.json' && request.method === 'GET') {
    return json(await modeloPanel(env))
  }

  if (url.pathname === '/panel/vivo') {
    // Solo desde el propio panel (protege contra WebSockets abiertos desde otros sitios).
    const origen = request.headers.get('origin')
    if (origen && origen !== url.origin) return html('Solicitud rechazada.', 403)
    return centro(env).fetch(request)
  }

  if (url.pathname === '/panel' && request.method === 'GET') {
    const nonce = b64u(aleatorio(16))
    const modelo = await modeloPanel(env)
    const csp = `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self' wss://${url.host} ws://${url.host}; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`
    return html(paginaLista(modelo, admin.usuario, url.searchParams.get('aviso'), nonce), 200, { 'content-security-policy': csp })
  }

  if (url.pathname === '/panel/nuevo') {
    if (request.method === 'GET') return html(paginaNuevo())
    const f = await formulario(request)
    const correo = (f.correo || '').toLowerCase()
    const meses = Number(f.meses)
    if (!f.nombre || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) || !(meses >= 1 && meses <= 60)) return html(paginaNuevo('Revise el nombre, el correo y los meses (1 a 60).', f), 422)
    if (await env.DB.prepare('SELECT id FROM acueductos WHERE correo = ?').bind(correo).first()) return html(paginaNuevo('Ya existe un acueducto con ese correo.', f), 422)
    const desde = /^\d{4}-\d{2}-\d{2}$/.test(f.desde || '') ? f.desde : hoy()
    const clave = claveTemporal()
    const r = await env.DB.prepare('INSERT INTO acueductos (nombre, nit, correo, clave_hash, vence, notas) VALUES (?, ?, ?, ?, ?, ?)').bind(f.nombre.slice(0, 120), (f.nit || '').slice(0, 30) || null, correo, await hashClave(clave), sumarMeses(desde, meses), (f.notas || '').slice(0, 500) || null).run()
    const id = r.meta.last_row_id
    await evento(env, id, 'creado', `${meses} meses por ${admin.usuario}`)
    const acueducto = await env.DB.prepare('SELECT * FROM acueductos WHERE id = ?').bind(id).first()
    return html(paginaCredenciales(acueducto, clave, 'Cuenta creada'))
  }

  const m = /^\/panel\/acueducto\/(\d+)(?:\/(renovar|estado|clave|liberar|archivo|tunel))?$/.exec(url.pathname)
  if (m) {
    const id = Number(m[1])
    const acueducto = await env.DB.prepare('SELECT * FROM acueductos WHERE id = ?').bind(id).first()
    if (!acueducto) return html('No existe ese acueducto.', 404)
    if (!m[2] && request.method === 'GET') {
      const { results: instalaciones } = await env.DB.prepare('SELECT * FROM instalaciones WHERE acueducto_id = ? ORDER BY id DESC').bind(id).all()
      const { results: eventos } = await env.DB.prepare('SELECT * FROM eventos WHERE acueducto_id = ? ORDER BY id DESC LIMIT 30').bind(id).all()
      // La hora de la última conexión sale del estado EN VIVO (el Centro la actualiza con cada aviso del PC); la de la
      // base de datos solo se escribe cuando algo cambia o cada 6 horas.
      let vivoTs = null
      let ahora = Date.now()
      try {
        const activa = instalaciones.find((i) => i.activa)
        const r = await (await centro(env).fetch('https://centro/instantanea')).json()
        ahora = r.ahora
        if (activa && r.vivo[activa.id]) vivoTs = r.vivo[activa.id].ts
      } catch { /* sin estado en vivo: se muestra lo guardado */ }
      return html(paginaAcueducto(acueducto, instalaciones, eventos, hoy(), { vivoTs, ahora, tunelConfigurado: tunelConfigurado(env), tunelUrl: acueducto.tunel_sub ? urlPublica(env, acueducto.tunel_sub) : null, aviso: url.searchParams.get('aviso'), malo: url.searchParams.get('malo') === '1' }))
    }
    if (request.method !== 'POST') return html('Método no permitido.', 405)
    const f = await formulario(request)
    if (m[2] === 'renovar') {
      const meses = Number(f.meses)
      if (!(meses >= 1 && meses <= 60)) return Response.redirect(new URL(`/panel/acueducto/${id}`, url), 303)
      const base = acueducto.vence > hoy() ? acueducto.vence : hoy()   // no pierde días si renueva antes de vencer
      const vence = sumarMeses(base, meses)
      await env.DB.prepare("UPDATE acueductos SET vence = ?, actualizado = datetime('now') WHERE id = ?").bind(vence, id).run()
      await evento(env, id, 'renovado', `${meses} meses (vence ${vence}) por ${admin.usuario}`)
      return Response.redirect(new URL(`/panel?aviso=${encodeURIComponent(`${acueducto.nombre}: renovado hasta ${vence}. El PC se actualiza solo la próxima vez que tenga internet.`)}`, url), 303)
    }
    if (m[2] === 'estado') {
      const estado = f.estado === 'suspendido' ? 'suspendido' : 'activo'
      await env.DB.prepare("UPDATE acueductos SET estado = ?, actualizado = datetime('now') WHERE id = ?").bind(estado, id).run()
      await evento(env, id, estado === 'suspendido' ? 'suspendido' : 'reactivado', admin.usuario)
      // Suspender CORTA el túnel al instante; reactivar lo vuelve a crear (con llave nueva).
      let aviso = ''
      if (acueducto.tunel_sub && tunelConfigurado(env)) {
        try {
          if (estado === 'suspendido') {
            await quitarTunel(env, acueducto.tunel_sub)
            await env.DB.prepare('UPDATE acueductos SET tunel_id = NULL WHERE id = ?').bind(id).run()
            await evento(env, id, 'tunel-cortado', 'por suspensión')
          } else if (!acueducto.tunel_id) {
            const t = await crearTunel(env, acueducto.tunel_sub)
            await env.DB.prepare('UPDATE acueductos SET tunel_id = ? WHERE id = ?').bind(t.id, id).run()
            await evento(env, id, 'tunel-activado', 'por reactivación')
          }
        } catch (error) {
          if (!(error instanceof FallaTunel)) throw error
          await evento(env, id, 'tunel-error', error.message.slice(0, 200))
          aviso = `?malo=1&aviso=${encodeURIComponent('El túnel no se pudo actualizar: ' + error.message)}`
        }
      }
      return Response.redirect(new URL(`/panel/acueducto/${id}${aviso}`, url), 303)
    }
    if (m[2] === 'clave') {
      const clave = claveTemporal()
      await env.DB.prepare("UPDATE acueductos SET clave_hash = ?, clave_temporal = 1, clave_usada = NULL, actualizado = datetime('now') WHERE id = ?").bind(await hashClave(clave), id).run()
      await evento(env, id, 'clave-restablecida', admin.usuario)
      return html(paginaCredenciales(acueducto, clave, 'Contraseña nueva', true))
    }
    if (m[2] === 'archivo') {
      // Licencia para instalar SIN internet (kit USB): firmada con el vencimiento de la cuenta,
      // sin atarla a un PC (no se conoce todavía). Cuando ese PC tenga internet, la activación
      // con correo y contraseña la ata al equipo. Queda en el historial.
      if (acueducto.estado !== 'activo') return html('La cuenta está suspendida: no se emite licencia.', 409)
      if (acueducto.vence < hoy()) return html('La cuenta está vencida: renuévela antes de emitir la licencia.', 409)
      const licencia = await firmarLicencia({
        v: 1, id: b64u(aleatorio(6)), acueducto: acueducto.nombre, nit: acueducto.nit || null,
        correo: acueducto.correo, emitida: hoy(), vence: acueducto.vence, tipo: 'sin-internet',
      }, env.LLAVE_PRIVADA)
      await evento(env, id, 'licencia-sin-internet', `vence ${acueducto.vence}, por ${admin.usuario}`)
      const nombre = acueducto.nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'acueducto'
      return new Response(licencia + '\n', { headers: {
        'content-type': 'text/plain; charset=utf-8',
        'content-disposition': `attachment; filename="licencia-${nombre}.undreocol"`,
        'cache-control': 'no-store',
      } })
    }
    if (m[2] === 'liberar') {
      await env.DB.prepare('UPDATE instalaciones SET activa = 0 WHERE acueducto_id = ?').bind(id).run()
      await evento(env, id, 'pc-liberado', `por ${admin.usuario}: puede activarse en un PC nuevo`)
      // El PC viejo conserva el token de su túnel: se cambia (borrar y crear), así solo sirve el del PC nuevo.
      let aviso = ''
      if (acueducto.tunel_sub && acueducto.tunel_id && tunelConfigurado(env)) {
        try {
          await quitarTunel(env, acueducto.tunel_sub)
          const t = await crearTunel(env, acueducto.tunel_sub)
          await env.DB.prepare('UPDATE acueductos SET tunel_id = ? WHERE id = ?').bind(t.id, id).run()
          await evento(env, id, 'tunel-rotado', 'por cambio de PC: el token del PC viejo ya no sirve')
        } catch (error) {
          if (!(error instanceof FallaTunel)) throw error
          await env.DB.prepare('UPDATE acueductos SET tunel_id = NULL WHERE id = ?').bind(id).run()
          await evento(env, id, 'tunel-error', error.message.slice(0, 200))
          aviso = `?malo=1&aviso=${encodeURIComponent('El túnel quedó cortado y no se pudo recrear: ' + error.message)}`
        }
      }
      return Response.redirect(new URL(`/panel/acueducto/${id}${aviso}`, url), 303)
    }
    if (m[2] === 'tunel') {
      const volver = (texto, malo = false) => Response.redirect(new URL(`/panel/acueducto/${id}?${malo ? 'malo=1&' : ''}aviso=${encodeURIComponent(texto)}`, url), 303)
      if (!tunelConfigurado(env)) return volver('El servidor todavía no tiene el permiso de Cloudflare (secreto CF_API_TOKEN). Ver HARNESS §8.9c.', true)
      if (await demasiadosIntentos(env, 'tunel:' + admin.id, 20)) return volver('Demasiados cambios seguidos. Espere unos minutos.', true)
      try {
        if (f.accion === 'quitar') {
          if (acueducto.tunel_sub) await quitarTunel(env, acueducto.tunel_sub)
          await env.DB.prepare('UPDATE acueductos SET tunel_sub = NULL, tunel_id = NULL WHERE id = ?').bind(id).run()
          await evento(env, id, 'tunel-quitado', `por ${admin.usuario}`)
          return volver('Acceso por internet quitado. El PC lo desinstala solo la próxima vez que tenga internet (unos 10 minutos).')
        }
        if (f.accion === 'activar' || f.accion === 'rotar') {
          if (acueducto.estado !== 'activo') return volver('La cuenta está suspendida: reactívela antes de dar acceso por internet.', true)
          const sub = validarSub(f.accion === 'rotar' ? acueducto.tunel_sub : f.sub)
          const otro = await env.DB.prepare('SELECT id FROM acueductos WHERE tunel_sub = ? AND id <> ?').bind(sub, id).first()
          if (otro) return volver(`El nombre «${sub}» ya lo usa otro acueducto.`, true)
          // Cambiar de nombre o rotar = borrar el túnel anterior (su token deja de servir) y crear uno nuevo.
          if (acueducto.tunel_sub) await quitarTunel(env, acueducto.tunel_sub)
          const t = await crearTunel(env, sub)
          await env.DB.prepare('UPDATE acueductos SET tunel_sub = ?, tunel_id = ? WHERE id = ?').bind(sub, t.id, id).run()
          await evento(env, id, f.accion === 'rotar' ? 'tunel-rotado' : 'tunel-activado', `${sub}.undreocol.com por ${admin.usuario}`)
          return volver(`Listo: ${urlPublica(env, sub)}. El PC lo recibe solo la próxima vez que tenga internet (unos 10 minutos).`)
        }
        return volver('Acción desconocida.', true)
      } catch (error) {
        if (!(error instanceof FallaTunel)) throw error
        await evento(env, id, 'tunel-error', error.message.slice(0, 200))
        return volver(error.message, true)
      }
    }
  }
  return html('No encontrado.', 404)
}
