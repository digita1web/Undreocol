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

export type DatosEmparejamiento = { codigo: string; huella: string; url: string }

/**
 * Lee lo que lleva el QR: `undreocol://emparejar?u=<https://IP>&f=<huella SHA-256>&c=<código>`.
 * Devuelve null si no es un QR de UndreoCol o si algún dato no tiene el formato esperado
 * (la dirección debe ser https y de una red local; la huella, 64 caracteres hexadecimales).
 */
export function leerQrEmparejamiento(texto: string): DatosEmparejamiento | null {
  let enlace: URL
  try { enlace = new URL(texto.trim()) } catch { return null }
  if (enlace.protocol !== 'undreocol:' || enlace.hostname !== 'emparejar') return null
  const url = enlace.searchParams.get('u') ?? ''
  const huella = (enlace.searchParams.get('f') ?? '').replace(/[^0-9a-f]/gi, '').toUpperCase()
  const codigo = (enlace.searchParams.get('c') ?? '').replace(/[\s-]/g, '').toUpperCase()
  if (!/^[0-9A-F]{64}$/.test(huella) || !/^[A-Z2-7]{20}$/.test(codigo)) return null
  let destino: URL
  try { destino = new URL(url) } catch { return null }
  if (destino.protocol !== 'https:' || destino.username || destino.password || destino.pathname !== '/' || destino.search || destino.hash) return null
  if (!esDireccionLocal(destino.hostname)) return null
  return { codigo, huella, url: destino.origin }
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
