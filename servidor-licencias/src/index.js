// Servidor de licencias de UndreoCol (Cloudflare Workers + D1).
//
//  Para los PC de los acueductos (JSON):
//    POST /api/activar   { correo, contrasena, instalacion, equipo }  → licencia atada a ese PC
//    POST /api/renovar   { instalacion, secreto }                     → licencia con la fecha actual
//    GET  /api/salud
//  Para el proveedor (panel web en /panel, con usuario y contraseña).
import { aleatorio, b64u, claveTemporal, firmarLicencia, hashClave, sha256Hex, verificarClave } from './cripto.js'
import { paginaAcueducto, paginaCredenciales, paginaEntrar, paginaLista, paginaMiClave, paginaNuevo } from './panel.js'

const ZONA = 'America/Bogota'
const DIAS_SESION_HORAS = 12

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    try {
      if (url.pathname === '/api/salud') return json({ estado: 'ok' })
      if (url.pathname === '/api/activar' && request.method === 'POST') return await activar(request, env)
      if (url.pathname === '/api/renovar' && request.method === 'POST') return await renovar(request, env)
      if (url.pathname === '/' ) return Response.redirect(new URL('/panel', url), 302)
      if (url.pathname.startsWith('/panel')) return await panel(request, env, url)
      return json({ mensaje: 'No encontrado.' }, 404)
    } catch (error) {
      console.error(error)
      return json({ mensaje: 'Error interno del servidor de licencias.' }, 500)
    }
  },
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

// ---------------------------------------------------------------- API de los PC

async function activar(request, env) {
  const { correo, contrasena, instalacion, equipo } = await leerJson(request)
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
  if (!acueducto.clave_usada) await env.DB.prepare("UPDATE acueductos SET clave_usada = datetime('now') WHERE id = ?").bind(acueducto.id).run()
  await evento(env, acueducto.id, 'activacion', String(equipo || ''))
  return json({
    licencia: await licenciaPara(env, acueducto, instHash),
    secreto,
    acueducto: acueducto.nombre,
    correo: acueducto.correo,
    vence: acueducto.vence,
    clave_temporal: Boolean(acueducto.clave_temporal),
  })
}

async function renovar(request, env) {
  const { instalacion, secreto } = await leerJson(request)
  if (!instalacion || !secreto) return json({ mensaje: 'Faltan datos.' }, 422)
  if (await demasiadosIntentos(env, 'renovar-ip:' + ip(request), 60)) return json({ mensaje: 'Demasiados intentos.' }, 429)
  const instHash = await sha256Hex(String(instalacion))
  const fila = await env.DB.prepare('SELECT i.id AS inst_id, i.secreto_hash, a.* FROM instalaciones i JOIN acueductos a ON a.id = i.acueducto_id WHERE i.instalacion_hash = ? AND i.activa = 1').bind(instHash).first()
  if (!fila || fila.secreto_hash !== (await sha256Hex(String(secreto)))) {
    return json({ mensaje: 'Este PC no está activado (o la licencia se pasó a otro PC). Actívelo con el correo y la contraseña del acueducto.' }, 401)
  }
  await env.DB.prepare("UPDATE instalaciones SET ultima_conexion = datetime('now') WHERE id = ?").bind(fila.inst_id).run()
  if (fila.estado !== 'activo') return json({ estado: 'suspendido', mensaje: 'La cuenta está suspendida. Comuníquese con Mateo Castro.' }, 403)
  return json({ licencia: await licenciaPara(env, fila, instHash), vence: fila.vence, acueducto: fila.nombre })
}

// ---------------------------------------------------------------- panel del proveedor

function tokenSesion(request) {
  return /(?:^|;\s*)sesion=([A-Za-z0-9_-]+)/.exec(request.headers.get('cookie') || '')?.[1]
}

async function adminActual(request, env) {
  const token = tokenSesion(request)
  if (!token) return null
  const fila = await env.DB.prepare("SELECT a.id, a.usuario FROM sesiones s JOIN administradores a ON a.id = s.admin_id WHERE s.token_hash = ? AND s.vence > datetime('now')").bind(await sha256Hex(token)).first()
  return fila || null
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
    await env.DB.prepare(`INSERT INTO sesiones (token_hash, admin_id, vence) VALUES (?, ?, datetime('now', '+${DIAS_SESION_HORAS} hours'))`).bind(await sha256Hex(token), admin.id).run()
    await env.DB.prepare("DELETE FROM sesiones WHERE vence < datetime('now')").run()
    return new Response(null, { status: 303, headers: { location: '/panel', 'set-cookie': `sesion=${token}; Path=/panel; HttpOnly; SameSite=Strict; Max-Age=${DIAS_SESION_HORAS * 3600}${segura ? '; Secure' : ''}` } })
  }

  const admin = await adminActual(request, env)
  if (!admin) return html(paginaEntrar(), url.pathname === '/panel' ? 200 : 401)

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

  if (url.pathname === '/panel' && request.method === 'GET') {
    const { results } = await env.DB.prepare(`
      SELECT a.*, (SELECT equipo FROM instalaciones i WHERE i.acueducto_id = a.id AND i.activa = 1 ORDER BY i.id DESC LIMIT 1) AS equipo,
             (SELECT ultima_conexion FROM instalaciones i WHERE i.acueducto_id = a.id AND i.activa = 1 ORDER BY i.id DESC LIMIT 1) AS ultima_conexion
      FROM acueductos a ORDER BY a.vence ASC`).all()
    return html(paginaLista(results, hoy(), admin.usuario, url.searchParams.get('aviso')))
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

  const m = /^\/panel\/acueducto\/(\d+)(?:\/(renovar|estado|clave|liberar|archivo))?$/.exec(url.pathname)
  if (m) {
    const id = Number(m[1])
    const acueducto = await env.DB.prepare('SELECT * FROM acueductos WHERE id = ?').bind(id).first()
    if (!acueducto) return html('No existe ese acueducto.', 404)
    if (!m[2] && request.method === 'GET') {
      const { results: instalaciones } = await env.DB.prepare('SELECT * FROM instalaciones WHERE acueducto_id = ? ORDER BY id DESC').bind(id).all()
      const { results: eventos } = await env.DB.prepare('SELECT * FROM eventos WHERE acueducto_id = ? ORDER BY id DESC LIMIT 30').bind(id).all()
      return html(paginaAcueducto(acueducto, instalaciones, eventos, hoy()))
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
      return Response.redirect(new URL(`/panel/acueducto/${id}`, url), 303)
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
      return Response.redirect(new URL(`/panel/acueducto/${id}`, url), 303)
    }
  }
  return html('No encontrado.', 404)
}
