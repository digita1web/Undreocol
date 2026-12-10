// Túneles de Cloudflare por acueducto (acceso desde datos móviles).
//
// Mismo diseño que scripts/cloudflare/tunel_acueducto.py (probado contra la cuenta real) y que Coolify
// («Cloudflare Tunnel con tokens de API»): el permiso de Cloudflare vive SOLO en este servidor
// (secreto CF_API_TOKEN, limitado a «Cuenta → Cloudflare Tunnel → Editar» y «Zona → DNS → Editar»
// de undreocol.com); al PC del acueducto solo llega el token de SU túnel, que no sirve para nada más.
//
// Reglas de seguridad:
//  * Solo toca la zona del dominio de UndreoCol (la busca por nombre; nunca otras zonas).
//  * NUNCA pisa un registro DNS que no sea el CNAME de ESTE túnel.
//  * Solo borra túneles y registros que ella misma puede identificar (nombre «undreocol-<sub>»).
//  * Idempotente: repetirla deja lo mismo. Nunca escribe ni imprime el token en los registros.

const RESERVADOS = new Set(['www', 'api', 'admin', 'mail', 'correo', 'smtp', 'imap', 'ftp', 'panel', 'licencias', 'soporte', 'app', 'ns', 'ns1', 'ns2', 'dev', 'test', 'status', 'cdn'])
const SUB_OK = /^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/
const SERVICIO_LOCAL = 'http://127.0.0.1:8081'   // el sitio de Caddy que solo escucha en el propio PC

export class FallaTunel extends Error {}

export function configurado(env) {
  return Boolean(env.CF_API_TOKEN)
}

export function validarSub(sub) {
  const s = String(sub || '').trim().toLowerCase()
  if (!SUB_OK.test(s)) throw new FallaTunel('El nombre debe tener solo letras minúsculas, números y guiones (sin tildes ni espacios), por ejemplo «limonar».')
  if (RESERVADOS.has(s)) throw new FallaTunel(`«${s}» está reservado. Use el nombre del acueducto.`)
  return s
}

export const dominio = (env) => env.CF_DOMINIO || 'undreocol.com'
export const urlPublica = (env, sub) => `https://${sub}.${dominio(env)}`

async function llamar(env, metodo, ruta, cuerpo) {
  const base = env.CF_API_BASE || 'https://api.cloudflare.com/client/v4'
  let r
  try {
    r = await fetch(base + ruta, {
      method: metodo,
      headers: { authorization: `Bearer ${env.CF_API_TOKEN}`, 'content-type': 'application/json' },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    })
  } catch {
    throw new FallaTunel('No se pudo hablar con Cloudflare. Intente de nuevo en un momento.')
  }
  let datos = null
  try { datos = await r.json() } catch { /* sin cuerpo */ }
  if (!datos || datos.success !== true) {
    const detalle = (datos?.errors || []).map((x) => x.message).filter(Boolean).join('; ') || `HTTP ${r.status}`
    // Solo el método y la ruta (sin el token ni el cuerpo).
    throw new FallaTunel(`Cloudflare rechazó ${metodo} ${ruta.split('?')[0]}: ${detalle}`)
  }
  return datos.result
}

/**
 * La zona del dominio y la cuenta de Cloudflare a la que pertenece. Los túneles se crean en ESA cuenta (la
 * del dominio), que puede ser distinta de la cuenta donde vive este servidor: por eso no se configura a
 * mano, se toma de la zona (así nunca puede quedar desalineada).
 */
async function zona(env) {
  const zonas = await llamar(env, 'GET', `/zones?name=${encodeURIComponent(dominio(env))}`)
  if (!Array.isArray(zonas) || zonas.length !== 1 || !zonas[0].account?.id) throw new FallaTunel(`No encontré la zona «${dominio(env)}» con el permiso de Cloudflare configurado (el token debe ser de la cuenta donde está el dominio).`)
  return { id: zonas[0].id, cuenta: zonas[0].account.id }
}

const nombreTunel = (sub) => `undreocol-${sub}`

async function buscarTunel(env, cuenta, sub) {
  const lista = await llamar(env, 'GET', `/accounts/${cuenta}/cfd_tunnel?is_deleted=false&name=${encodeURIComponent(nombreTunel(sub))}`)
  return (lista || []).find((t) => t.name === nombreTunel(sub)) || null
}

async function buscarDns(env, zonaId, host) {
  const lista = await llamar(env, 'GET', `/zones/${zonaId}/dns_records?name=${encodeURIComponent(host)}`)
  return (lista || [])[0] || null
}

/** Crea (o reutiliza) el túnel y su dirección. Devuelve { id, host }. */
export async function crearTunel(env, subEntrada) {
  const sub = validarSub(subEntrada)
  const { id: zonaId, cuenta } = await zona(env)
  const host = `${sub}.${dominio(env)}`
  let tunel = await buscarTunel(env, cuenta, sub)
  const registro = await buscarDns(env, zonaId, host)
  // ANTES de crear nada: si la dirección ya es de otro registro (o de un túnel que no es este), no se sigue.
  if (registro && !(tunel && registro.type === 'CNAME' && registro.content === `${tunel.id}.cfargotunnel.com`)) {
    throw new FallaTunel(`Ya existe un registro DNS «${host}» (${registro.type} → ${registro.content}) que NO es de este túnel. No lo piso: revíselo a mano.`)
  }
  if (!tunel) {
    const secreto = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    tunel = await llamar(env, 'POST', `/accounts/${cuenta}/cfd_tunnel`, { name: nombreTunel(sub), config_src: 'cloudflare', tunnel_secret: secreto })
  }
  const destino = `${tunel.id}.cfargotunnel.com`
  // Qué recibe el túnel: solo este nombre; todo lo demás, 404.
  await llamar(env, 'PUT', `/accounts/${cuenta}/cfd_tunnel/${tunel.id}/configurations`, {
    config: { ingress: [{ hostname: host, service: SERVICIO_LOCAL, originRequest: { connectTimeout: 10 } }, { service: 'http_status:404' }] },
  })
  if (!registro) {
    await llamar(env, 'POST', `/zones/${zonaId}/dns_records`, { type: 'CNAME', name: host, content: destino, proxied: true, comment: `UndreoCol: ${nombreTunel(sub)}` })
  } else if (!registro.proxied) {
    await llamar(env, 'PATCH', `/zones/${zonaId}/dns_records/${registro.id}`, { proxied: true })
  }
  return { id: tunel.id, host }
}

/** Token de conexión del PC (secreto). Solo se entrega al PC autenticado; nunca se guarda ni se registra. */
export async function tokenTunel(env, tunelId) {
  if (!/^[0-9a-f-]{36}$/i.test(String(tunelId || ''))) throw new FallaTunel('Identificador de túnel inválido.')
  const { cuenta } = await zona(env)
  const token = await llamar(env, 'GET', `/accounts/${cuenta}/cfd_tunnel/${tunelId}/token`)
  if (typeof token !== 'string' || token.length < 40) throw new FallaTunel('Cloudflare no devolvió el token del túnel.')
  return token
}

/** Corta y borra el túnel y su DNS (solo si son de este túnel). Es lo que revoca el acceso de inmediato. */
export async function quitarTunel(env, subEntrada) {
  const sub = validarSub(subEntrada)
  const { id: zonaId, cuenta } = await zona(env)
  const host = `${sub}.${dominio(env)}`
  const tunel = await buscarTunel(env, cuenta, sub)
  const registro = await buscarDns(env, zonaId, host)
  if (registro && tunel && registro.type === 'CNAME' && registro.content === `${tunel.id}.cfargotunnel.com`) {
    await llamar(env, 'DELETE', `/zones/${zonaId}/dns_records/${registro.id}`)
  }
  if (tunel) {
    await llamar(env, 'DELETE', `/accounts/${cuenta}/cfd_tunnel/${tunel.id}/connections`)   // cierra lo abierto
    await llamar(env, 'DELETE', `/accounts/${cuenta}/cfd_tunnel/${tunel.id}`)
  }
}
