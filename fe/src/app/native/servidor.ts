/**
 * App del lector (APK): dónde está el servidor y qué plugin nativo hay.
 *
 * En el navegador la API es relativa (`/api`, mismo origen). Dentro del APK la app vive en
 * `https://localhost` (archivos empaquetados), así que la dirección del PC de la oficina se
 * guarda al emparejar el celular y todas las llamadas van a esa dirección.
 */

type PluginConfianza = {
  /** Descarga el certificado raíz de http://host/ca.crt, comprueba su huella SHA-256 y lo deja como único de confianza. */
  emparejar(opciones: { huella: string; url: string }): Promise<{ huella: string }>
  /** Borra el certificado guardado. */
  olvidar(): Promise<void>
}

type CapacitorGlobal = { isNativePlatform?: () => boolean; Plugins?: { Confianza?: PluginConfianza } }

const CLAVE_SERVIDOR = 'undreocol.servidor.v1'

function capacitor(): CapacitorGlobal | undefined {
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor
}

/** true solo dentro del APK (nunca en el navegador ni en la PWA instalada). */
export function esApp(): boolean {
  return Boolean(capacitor()?.isNativePlatform?.())
}

export function pluginConfianza(): PluginConfianza | null {
  return capacitor()?.Plugins?.Confianza ?? null
}

/** Dirección del PC de la oficina con la que se emparejó este celular (`https://192.168.0.102`), o null. */
export function servidorGuardado(): string | null {
  try { return window.localStorage.getItem(CLAVE_SERVIDOR) } catch { return null }
}

export function guardarServidor(url: string): void {
  window.localStorage.setItem(CLAVE_SERVIDOR, url)
}

export function olvidarServidor(): void {
  try { window.localStorage.removeItem(CLAVE_SERVIDOR) } catch { /* sin almacenamiento: nada que borrar */ }
}

/** Base de la API: en el APK, la del PC emparejado; en el navegador, la configurada al compilar. */
export function apiBase(porDefecto: string): string {
  if (!esApp()) return porDefecto
  const servidor = servidorGuardado()
  return servidor ? `${servidor}/api` : porDefecto
}

/**
 * Dominio de UndreoCol con certificado público (Camino B). FIJO en la app a propósito: un QR no
 * puede llevar al celular a otro dominio (si pudiera, un QR falso mandaría las lecturas a otro servidor).
 */
export const DOMINIO_PUBLICO = 'undreocol.com'

/** `huella` null = dirección pública con certificado público: no se fija ninguna CA. */
export type DatosEmparejamiento = { codigo: string; huella: string | null; url: string }

/** Un solo subdominio de undreocol.com (ej.: limonar.undreocol.com). Nada de dos niveles ni sufijos disfrazados. */
export function esDireccionPublica(host: string): boolean {
  const sufijo = `.${DOMINIO_PUBLICO}`
  if (!host.endsWith(sufijo)) return false
  return /^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/.test(host.slice(0, -sufijo.length))
}

/**
 * Lee lo que lleva el QR. Dos formas, y solo dos:
 *  - red local:  `undreocol://emparejar?u=<https://IP privada>&f=<huella SHA-256 de la CA>&c=<código>`
 *  - dirección pública: `undreocol://emparejar?u=<https://<acueducto>.undreocol.com>&c=<código>` (SIN huella)
 * Devuelve null si no es un QR de UndreoCol o si algo no tiene exactamente el formato esperado.
 */
export function leerQrEmparejamiento(texto: string): DatosEmparejamiento | null {
  let enlace: URL
  try { enlace = new URL(texto.trim()) } catch { return null }
  if (enlace.protocol !== 'undreocol:' || enlace.hostname !== 'emparejar') return null
  const url = enlace.searchParams.get('u') ?? ''
  const conHuella = enlace.searchParams.has('f')
  const huella = (enlace.searchParams.get('f') ?? '').replace(/[^0-9a-f]/gi, '').toUpperCase()
  const codigo = (enlace.searchParams.get('c') ?? '').replace(/[\s-]/g, '').toUpperCase()
  if (!/^[A-Z2-7]{20}$/.test(codigo)) return null
  let destino: URL
  try { destino = new URL(url) } catch { return null }
  if (destino.protocol !== 'https:' || destino.username || destino.password || destino.pathname !== '/' || destino.search || destino.hash) return null
  if (esDireccionLocal(destino.hostname)) {
    // Certificado propio de la oficina: la huella es obligatoria y exacta.
    return /^[0-9A-F]{64}$/.test(huella) ? { codigo, huella, url: destino.origin } : null
  }
  if (esDireccionPublica(destino.hostname)) {
    // Certificado público: sin puerto y sin huella (una huella aquí indica un QR armado a mano o alterado).
    return !destino.port && !conHuella ? { codigo, huella: null, url: destino.origin } : null
  }
  return null
}

/** Solo IP privadas (192.168.x.x, 10.x.x.x, 172.16–31.x.x) o nombres `.local`: nunca internet. */
export function esDireccionLocal(host: string): boolean {
  const ip = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (ip) {
    const [a, b] = [Number(ip[1]), Number(ip[2])]
    return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
  }
  return /^[a-z0-9-]+\.local$/i.test(host)
}
