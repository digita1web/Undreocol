// Criptografía del servidor de licencias (Web Crypto de Cloudflare Workers).

const texto = new TextEncoder()

export function b64u(bytes) {
  let s = ''
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function deB64u(cadena) {
  const s = cadena.replace(/-/g, '+').replace(/_/g, '/')
  const binario = atob(s + '='.repeat((4 - (s.length % 4)) % 4))
  return Uint8Array.from(binario, (c) => c.charCodeAt(0))
}

export function aleatorio(n) {
  return crypto.getRandomValues(new Uint8Array(n))
}

export async function sha256Hex(valor) {
  const hash = await crypto.subtle.digest('SHA-256', typeof valor === 'string' ? texto.encode(valor) : valor)
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Comparación en tiempo constante (no revela cuántos caracteres coinciden). */
export function iguales(a, b) {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return r === 0
}

// PBKDF2-SHA256. El plan gratis de Workers da ~10 ms de CPU por petición: 30.000
// iteraciones caben. Las contraseñas temporales son aleatorias y largas (~80 bits) y
// los intentos están limitados, así que no dependen solo del costo del hash.
const ITERACIONES = 30000

export async function hashClave(clave, iteraciones = ITERACIONES) {
  const sal = aleatorio(16)
  const derivada = await derivar(clave, sal, iteraciones)
  return `pbkdf2$${iteraciones}$${b64u(sal)}$${b64u(derivada)}`
}

export async function verificarClave(clave, guardado) {
  const [tipo, it, sal, hash] = String(guardado).split('$')
  if (tipo !== 'pbkdf2' || !it || !sal || !hash) return false
  const derivada = await derivar(clave, deB64u(sal), Number(it))
  return iguales(b64u(derivada), hash)
}

async function derivar(clave, sal, iteraciones) {
  const base = await crypto.subtle.importKey('raw', texto.encode(clave), 'PBKDF2', false, ['deriveBits'])
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iteraciones }, base, 256)
}

/** Contraseña temporal fácil de dictar: 3 grupos de 4 (ej. Kp7m-Lx3q-Wr9t), sin 0/O/1/l/I. */
export function claveTemporal() {
  const alfabeto = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const grupos = []
  for (let g = 0; g < 3; g++) {
    let s = ''
    while (s.length < 4) {
      const b = aleatorio(1)[0]
      if (b < 256 - (256 % alfabeto.length)) s += alfabeto[b % alfabeto.length]
    }
    grupos.push(s)
  }
  return grupos.join('-')
}

/**
 * Firma una licencia con el MISMO formato que valida el sistema del acueducto
 * (be/app/Services/LicenseService.php): UNDREOCOL1.<datos>.<firma Ed25519>.
 * `llavePrivada` = el archivo de la llave maestra (base64url de la clave secreta de
 * libsodium: 32 bytes de semilla + 32 de llave pública).
 */
export async function firmarLicencia(datos, llavePrivada) {
  const secreta = deB64u(String(llavePrivada).trim())
  if (secreta.length !== 64) throw new Error('LLAVE_PRIVADA no es una llave Ed25519 de libsodium (64 bytes).')
  const llave = await crypto.subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', d: b64u(secreta.slice(0, 32)), x: b64u(secreta.slice(32)) }, { name: 'Ed25519' }, false, ['sign'])
  const cuerpo = 'UNDREOCOL1.' + b64u(texto.encode(JSON.stringify(datos)))
  const firma = await crypto.subtle.sign({ name: 'Ed25519' }, llave, texto.encode(cuerpo))
  return cuerpo + '.' + b64u(firma)
}

// ---------------------------------------------------------------- verificación en dos pasos (TOTP)
// Estándar RFC 6238 (el que usan Google Authenticator, Microsoft Authenticator, etc.):
// código de 6 números que cambia cada 30 segundos, calculado con HMAC-SHA1.

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function base32(bytes) {
  let bits = 0, valor = 0, salida = ''
  for (const b of new Uint8Array(bytes)) {
    valor = (valor << 8) | b
    bits += 8
    while (bits >= 5) { salida += BASE32[(valor >>> (bits - 5)) & 31]; bits -= 5 }
  }
  if (bits > 0) salida += BASE32[(valor << (5 - bits)) & 31]
  return salida
}

export function deBase32(texto) {
  const limpio = String(texto).toUpperCase().replace(/[^A-Z2-7]/g, '')
  let bits = 0, valor = 0
  const salida = []
  for (const c of limpio) {
    valor = (valor << 5) | BASE32.indexOf(c)
    bits += 5
    if (bits >= 8) { salida.push((valor >>> (bits - 8)) & 255); bits -= 8 }
  }
  return new Uint8Array(salida)
}

/** Código TOTP de 6 dígitos para un paso de 30 s. */
export async function codigoTotp(secretoBase32, paso) {
  const llave = await crypto.subtle.importKey('raw', deBase32(secretoBase32), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
  const contador = new Uint8Array(8)
  let p = paso
  for (let i = 7; i >= 0; i--) { contador[i] = p & 255; p = Math.floor(p / 256) }
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', llave, contador))
  const o = h[19] & 15
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]
  return String(n % 1000000).padStart(6, '0')
}

/**
 * Verifica un código (acepta el paso anterior y el siguiente por diferencias de reloj).
 * Devuelve el paso usado (para no aceptar el mismo código dos veces) o null.
 */
export async function verificarTotp(secretoBase32, codigo, ultimoPaso = 0, ahora = Date.now()) {
  const limpio = String(codigo || '').replace(/\D/g, '')
  if (limpio.length !== 6) return null
  const actual = Math.floor(ahora / 30000)
  for (const p of [actual - 1, actual, actual + 1]) {
    if (p <= ultimoPaso) continue
    if (iguales(await codigoTotp(secretoBase32, p), limpio)) return p
  }
  return null
}

export function secretoTotp() {
  return base32(aleatorio(20))   // 160 bits, lo recomendado por el estándar
}

/** 8 códigos de emergencia de un solo uso, fáciles de copiar (ej. 7KQ4-M2ZD). */
export function codigosEmergencia() {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from({ length: 8 }, () => {
    let s = ''
    while (s.length < 8) { const b = aleatorio(1)[0]; if (b < 256 - (256 % alfabeto.length)) s += alfabeto[b % alfabeto.length] }
    return s.slice(0, 4) + '-' + s.slice(4)
  })
}
