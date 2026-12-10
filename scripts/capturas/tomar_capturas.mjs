// Toma las capturas del README sobre una oficina de DEMOSTRACIÓN (ver sembrar_demo.mjs). Usa Playwright (Apache-2.0) con
// el Chromium que ya instala la suite de QA.
//
//   node scripts/capturas/tomar_capturas.mjs <carpeta-de-salida> [web=http://127.0.0.1:5173] [api=http://127.0.0.1:8000/api]
//
// Requiere el backend en :8000, la web en :5173 y la oficina sembrada con sembrar_demo.mjs (clave del administrador y del lector
// fijas de la demostración). Deja PNG; scripts/capturas/optimizar.py los convierte a WebP para docs/capturas/.
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
const require = createRequire(new URL('../../fe/package.json', import.meta.url))
const { chromium } = require('playwright-core')

const [SALIDA = '/tmp/undreocol-capturas', WEB = 'http://127.0.0.1:5173', API = 'http://127.0.0.1:8000/api'] = process.argv.slice(2)
mkdirSync(SALIDA, { recursive: true })
const EJECUTABLE = process.env.CHROME_BIN ?? join(homedir(), '.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell')
const ADMIN = { usuario: 'admin', clave: 'Demo-Admin-2026' }
const LECTOR = { usuario: 'lector_carlos', clave: 'Demo-Lector-2026' }
const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

const navegador = await chromium.launch({ executablePath: EJECUTABLE })
const errores = []

async function entrar(contexto, usuario, clave, esperar) {
  const pagina = await contexto.newPage()
  pagina.on('pageerror', (e) => errores.push(`${usuario}: ${e.message}`))
  await pagina.goto(`${WEB}/login`)
  await pagina.fill('input[autocomplete=username]', usuario)
  await pagina.fill('#login-password', clave)
  await pagina.click('form button[type=submit]')
  await pagina.waitForURL(esperar, { timeout: 20000 })
  return pagina
}
async function foto(pagina, nombre, { ruta, esperar = 1200, completa = false, recorte } = {}) {
  if (ruta) await pagina.goto(`${WEB}${ruta}`)
  await pagina.waitForLoadState('networkidle').catch(() => {})
  await dormir(esperar)
  await pagina.screenshot({ path: `${SALIDA}/${nombre}.png`, fullPage: completa, ...(recorte ? { clip: recorte } : {}) })
  console.log('  ✔', nombre)
}

// ------------------------------------------------------------------ oficina (escritorio)
const escritorio = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: 'es-CO', timezoneId: 'America/Bogota', reducedMotion: 'reduce' })
const admin = await entrar(escritorio, ADMIN.usuario, ADMIN.clave, /\/admin\//)
await foto(admin, 'admin-inicio', { ruta: '/admin/inicio', esperar: 1800 })
await foto(admin, 'admin-suscriptores', { ruta: '/admin/suscriptores' })
await foto(admin, 'admin-recibos', { ruta: '/admin/recibos' })
await foto(admin, 'admin-pagos', { ruta: '/admin/pagos' })
await foto(admin, 'admin-caja', { ruta: '/admin/caja' })
await foto(admin, 'admin-reportes', { ruta: '/admin/reportes', esperar: 1800 })
await foto(admin, 'admin-ajustes', { ruta: '/admin/ajustes', esperar: 1500 })
await foto(admin, 'admin-lectores', { ruta: '/admin/lectores' })
await foto(admin, 'sitio-publico', { ruta: '/sitio', esperar: 2000 })
// Sección de recaudo de la página pública (baja hasta su título para que se vea el resumen y la tabla).
await admin.getByRole('heading', { name: /recaudo/i }).first().scrollIntoViewIfNeeded().catch(() => {})
await admin.evaluate(() => window.scrollBy(0, 300))
await foto(admin, 'sitio-recaudo', { esperar: 2500 })

// El recibo impreso: el PDF real que genera el servidor, convertido a imagen.
const sesion = await (await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ login: ADMIN.usuario, password: ADMIN.clave }) })).json()
for (const lote of [6, 5, 4, 3, 2, 1]) {
  const r = await fetch(`${API}/admin/receipts/batches/${lote}/pdf`, { headers: { Authorization: `Bearer ${sesion.token}`, Accept: 'application/pdf' } })
  if (r.ok && (r.headers.get('content-type') || '').includes('pdf')) { writeFileSync(`${SALIDA}/recibo.pdf`, Buffer.from(await r.arrayBuffer())); console.log('  ✔ recibo.pdf (lote', lote + ')'); break }
}

// ------------------------------------------------------------------ app del lector (celular)
const celular = await navegador.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-CO', timezoneId: 'America/Bogota', reducedMotion: 'reduce' })
const lector = await entrar(celular, LECTOR.usuario, LECTOR.clave, /\/lector/)
console.log('  lector en', new URL(lector.url()).pathname)
await foto(lector, 'lector-inicio', { esperar: 2500 })
await foto(lector, 'lector-suscriptores', { ruta: '/lector/suscriptores', esperar: 2000 })
// La pantalla de lectura de un suscriptor y la de escanear el medidor (la cámara no existe en el navegador de pruebas).
await foto(lector, 'lector-lectura', { ruta: '/lector/lectura', esperar: 2200 })
await foto(lector, 'lector-escanear', { ruta: '/lector/escanear', esperar: 2000 })
await foto(lector, 'lector-sincronizacion', { ruta: '/lector/sincronizacion', esperar: 1800 })
await navegador.close()
console.log(errores.length ? `Errores de la página: ${errores.slice(0, 5).join(' | ')}` : 'Sin errores de la página.')
