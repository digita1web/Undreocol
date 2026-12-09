import { spawn, type ChildProcess } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/**
 * Levanta un Caddy REAL con la plantilla de producción (instalacion/windows/plantillas/Caddyfile.plantilla):
 * HTTPS con su CA interna sobre la IP privada de este equipo, puerto 80 para /conectar, /ca.crt y /app.apk.
 * El backend y el frontend de la suite quedan detrás (reverse_proxy), igual que php-cgi y fe/dist en producción.
 */
export const IP_RED = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address))?.address ?? ''
export const PUERTO_HTTPS = 8443
export const PUERTO_HTTP = 8081
export const URL_HTTPS = `https://${IP_RED}:${PUERTO_HTTPS}`
export const URL_HTTP = `http://${IP_RED}:${PUERTO_HTTP}`
/** Contenido del «APK» de prueba: lo que se sirve en /app.apk debe salir idéntico. */
export const APK_FALSO = Buffer.from('PK\u0003\u0004 APK de prueba de la auditoria\n'.repeat(50))

import { createHash as hashAPK } from 'node:crypto'
/** SHA-256 del «APK» de prueba: la hoja del administrador debe mostrarla. */
export const HUELLA_APK_FALSO = hashAPK('sha256').update(APK_FALSO).digest('hex')

const CADDY = process.env.QA_CADDY_BIN ?? path.join(os.homedir(), '.local', 'bin', 'caddy')

export function caddyDisponible(): boolean {
  return Boolean(IP_RED) && existsSync(CADDY)
}

export type RedLocal = { parar: () => void; huellaCa: string; carpeta: string }

export async function levantarRedLocal(raiz: string, archivoCaBackend: string): Promise<RedLocal> {
  const carpeta = mkdtempSync(path.join(os.tmpdir(), 'qa-red-'))
  const datos = path.join(carpeta, 'datos'); mkdirSync(path.join(datos, 'caddy'), { recursive: true })
  const dist = path.join(carpeta, 'dist'); mkdirSync(path.join(dist, 'app'), { recursive: true })
  // Copia del frontend compilado + el «APK» de prueba (como lo deja construir_paquete.sh).
  const { cpSync } = await import('node:fs')
  cpSync(path.join(raiz, 'fe', 'dist'), dist, { recursive: true })
  writeFileSync(path.join(dist, 'app', 'UndreoCol-Lector.apk'), APK_FALSO)
  writeFileSync(path.join(dist, 'app', 'UndreoCol-Lector.apk.sha256'), `${HUELLA_APK_FALSO}  UndreoCol-Lector.apk\n`)

  const plantilla = readFileSync(path.join(raiz, 'instalacion', 'windows', 'plantillas', 'Caddyfile.plantilla'), 'utf8')
  const valores: Record<string, string> = {
    PUERTO_HTTP: String(PUERTO_HTTP), PUERTO_HTTPS: String(PUERTO_HTTPS), IP: IP_RED, SUFIJO_PUERTO_HTTPS: `:${PUERTO_HTTPS}`,
    BE_PUBLIC: path.join(raiz, 'be', 'public'), STORAGE_PUBLICO: carpeta, FE_DIST: dist, LOGS: carpeta, CA_DIR: path.join(datos, 'caddy'),
    // En producción es php_fastcgi; aquí el backend de la suite (php -S) hace de php-cgi.
    BLOQUE_PHP: '\t\treverse_proxy 127.0.0.1:8000',
  }
  let texto = plantilla
  for (const [k, v] of Object.entries(valores)) texto = texto.split(`{{${k}}}`).join(v)
  const archivo = path.join(carpeta, 'Caddyfile'); writeFileSync(archivo, texto)

  const proceso: ChildProcess = spawn(CADDY, ['run', '--config', archivo, '--adapter', 'caddyfile'], {
    env: { ...process.env, XDG_DATA_HOME: path.join(carpeta, 'xdg'), XDG_CONFIG_HOME: path.join(carpeta, 'xdgc') }, stdio: 'ignore',
  })
  const raizCa = path.join(carpeta, 'xdg', 'caddy', 'pki', 'authorities', 'local', 'root.crt')
  for (let i = 0; i < 120 && !existsSync(raizCa); i += 1) await new Promise((r) => setTimeout(r, 500))
  if (!existsSync(raizCa)) { proceso.kill(); throw new Error('Caddy no creó su CA interna') }
  // Igual que Publicar-CaRaiz del instalador: la CA raíz queda con nombre fijo y el backend la lee.
  copyFileSync(raizCa, path.join(datos, 'caddy', 'UndreoCol-CA.crt'))
  copyFileSync(raizCa, archivoCaBackend)
  const { createHash, X509Certificate } = await import('node:crypto')
  const huellaCa = createHash('sha256').update(new X509Certificate(readFileSync(raizCa)).raw).digest('hex').toUpperCase()
  // Espera a que el puerto 80 responda.
  for (let i = 0; i < 60; i += 1) { try { await fetch(`${URL_HTTP}/ca.crt`); break } catch { await new Promise((r) => setTimeout(r, 500)) } }
  return { parar: () => proceso.kill(), huellaCa, carpeta }
}
