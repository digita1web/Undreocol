// Prueba de punta a punta de Ajustes → Actualizaciones (descargar e instalar desde el sistema).
//
// Monta un servidor de actualizaciones de prueba (con pedazos HTTP Range y lento a propósito,
// para ver la barra) y un paquete firmado con una LLAVE DE PRUEBA fija (nunca la maestra).
// El backend debe arrancar con (ver HARNESS §3):
//   UNDREOCOL_ACTUALIZACIONES=http://127.0.0.1:8765  LICENCIA_CLAVE_PRUEBA=<la que imprime --llave>
// y E2E_DB=<ruta de la base> para que la prueba haga de «tarea de Windows» con artisan.
//
// Verifica: «Buscar ahora» ofrece la versión; «Descargar versión nueva» muestra la barra subiendo
// (MB y %), pide el paquete por pedazos, queda «Descargada y verificada»; «Instalar ahora»
// pide confirmar DENTRO de la tarjeta (sin ventanas del navegador) y muestra las etapas; la
// «tarea» usa el archivo ya descargado (no lo vuelve a bajar) y la pantalla termina en «¡Listo!».
//
// Uso: ADMIN_PASS=... E2E_DB=... node scripts/e2e_actualizacion.mjs /tmp/capturas   (sale con 1 si algo falla)
//      node scripts/e2e_actualizacion.mjs --llave     (imprime la llave pública de prueba)

import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash, createPrivateKey, createPublicKey, randomBytes, sign } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Llave de PRUEBA (semilla fija y pública en el repositorio: no protege nada a propósito).
const SEMILLA = Buffer.alloc(32, 7)
const privada = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), SEMILLA]), format: 'der', type: 'pkcs8' })
const publicaB64u = createPublicKey(privada).export({ format: 'jwk' }).x
if (process.argv[2] === '--llave') { console.log(publicaB64u); process.exit(0) }

const outDir = process.argv[2] ?? '/tmp/e2e-actualizacion'
const API = process.env.API_BASE ?? 'http://127.0.0.1:8000/api'
const WEB = process.env.PREVIEW_BASE ?? 'http://127.0.0.1:4173'
const ADMIN_PASS = process.env.ADMIN_PASS ?? ''
const ADMIN_NEW_PASS = process.env.ADMIN_NEW_PASS ?? 'Admin-Actualiza-1'
const E2E_DB = process.env.E2E_DB ?? ''
const BE = join(dirname(fileURLToPath(import.meta.url)), '..', 'be')
const BIN = process.env.CHROME_BIN ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`
const PORT = 9342
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let proc = null
let servidor = null
const fail = (msg, extra = {}) => { console.log(JSON.stringify({ ok: false, error: msg, ...extra }, null, 2)); proc?.kill('SIGKILL'); servidor?.close(); process.exit(1) }
if (!E2E_DB) fail('Falta E2E_DB (la base del backend) para hacer de tarea de Windows.')

// ---------- Servidor de actualizaciones de prueba ----------
const b64u = (b) => Buffer.from(b).toString('base64url')
const paquete = randomBytes(5 * 1024 * 1024 + 123456)
const datos = { v: 1, version: '2099.12.31-prueba', orden: 4102444800, archivo: 'UndreoCol-Actualizacion.zip', sha256: createHash('sha256').update(paquete).digest('hex'), tamano: paquete.length, fecha: '2099-12-31', notas: 'Versión de prueba.' }
const cuerpo = `UNDREOCOLACT1.${b64u(JSON.stringify(datos))}`
const manifiesto = `${cuerpo}.${b64u(sign(null, Buffer.from(cuerpo), privada))}`
const rangos = []
servidor = createServer(async (req, res) => {
  if (req.url.endsWith('.json')) { res.end(manifiesto); return }
  if (!req.url.endsWith('.zip')) { res.statusCode = 404; res.end(); return }
  const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? '')
  rangos.push(req.headers.range ?? '(entero)')
  const desde = m ? Number(m[1]) : 0
  const hasta = m ? Math.min(Number(m[2]), paquete.length - 1) : paquete.length - 1
  res.writeHead(m ? 206 : 200, { 'Content-Length': hasta - desde + 1, ...(m ? { 'Content-Range': `bytes ${desde}-${hasta}/${paquete.length}` } : {}) })
  for (let i = desde; i <= hasta; i += 256 * 1024) {   // ~2,5 MB/s: se alcanza a ver la barra
    res.write(paquete.subarray(i, Math.min(i + 256 * 1024, hasta + 1)))
    await sleep(100)
  }
  res.end()
}).listen(8765, '127.0.0.1')

async function api(path, { token, method = 'GET', body, expect } = {}) {
  const res = await fetch(`${API}${path}`, { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const json = await res.json().catch(() => ({}))
  if (expect ? res.status !== expect : !res.ok) fail(`API ${method} ${path} -> ${res.status}`, { json })
  return json
}
// Asíncrono: así el servidor de prueba de esta misma prueba sigue respondiendo mientras corre artisan.
const artisan = async (...args) => (await promisify(execFile)('php', ['artisan', 'undreocol:actualizacion', ...args], { cwd: BE, env: { ...process.env, DB_CONNECTION: 'sqlite', DB_DATABASE: E2E_DB, UNDREOCOL_ACTUALIZACIONES: 'http://127.0.0.1:8765', LICENCIA_CLAVE_PRUEBA: publicaB64u }, encoding: 'utf8' })).stdout

const l = await api('/auth/login', { method: 'POST', body: { login: 'admin', password: ADMIN_PASS } })
if (l.must_change_password) await api('/auth/change-password', { token: l.token, method: 'POST', body: { current_password: ADMIN_PASS, password: ADMIN_NEW_PASS, password_confirmation: ADMIN_NEW_PASS } })
const adminPass = l.must_change_password ? ADMIN_NEW_PASS : ADMIN_PASS

// ---------- Navegador ----------
if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true, () => false)) fail(`El puerto ${PORT} ya está en uso.`)
mkdirSync(outDir, { recursive: true })
rmSync(`${outDir}/perfil-actualizacion`, { recursive: true, force: true })
proc = spawn(BIN, [`--remote-debugging-port=${PORT}`, '--no-sandbox', '--window-size=1280,900', '--no-proxy-server', `--user-data-dir=${outDir}/perfil-actualizacion`, 'about:blank'], { stdio: 'ignore' })
let ws
for (let i = 0; i < 40 && !ws; i++) { try { const pg = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page'); if (pg) ws = new WebSocket(pg.webSocketDebuggerUrl) } catch { await sleep(250) } }
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0
const pend = new Map()
const consoleErrors = []
let dialogos = 0
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data)
  if (msg.id && pend.has(msg.id)) { pend.get(msg.id)(msg); pend.delete(msg.id) }
  if (msg.method === 'Page.javascriptDialogOpening') dialogos++
  if (msg.method === 'Runtime.exceptionThrown') consoleErrors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
})
const send = (method, params = {}) => new Promise((r) => { const mid = ++id; pend.set(mid, r); ws.send(JSON.stringify({ id: mid, method, params })) })
const ev = async (x) => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value
const tarjeta = () => ev(`document.querySelector('[data-testid=updates-card]')?.innerText ?? ''`)
const shot = async (n) => { await ev(`document.querySelector('[data-testid=updates-card]')?.scrollIntoView({ block: 'center' })`); await sleep(150); writeFileSync(`${outDir}/${n}.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) }
const waitFor = async (expr, what, ms = 20000) => { for (let t = 0; t < ms; t += 200) { if (await ev(expr)) return; await sleep(200) } await shot('error_timeout'); fail(`Timeout esperando: ${what}`, { tarjeta: await tarjeta(), consoleErrors }) }
const clic = (texto) => ev(`(() => { const b = [...document.querySelectorAll('[data-testid=updates-card] button')].find((x) => x.textContent.includes(${JSON.stringify(texto)})); if (!b || b.disabled) return false; b.click(); return true })()`)
const SET = `const setVal = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) };`

await send('Page.enable'); await send('Runtime.enable')
await send('Page.navigate', { url: `${WEB}/login` })
await waitFor('!!document.querySelector("#login-password")', 'login')
await ev(`(() => { ${SET} setVal(document.querySelector('input[autocomplete=username]'), 'admin'); setVal(document.querySelector('#login-password'), ${JSON.stringify(adminPass)}); document.querySelector('form button[type=submit]').click() })()`)
await waitFor('location.pathname === "/admin/inicio"', 'inicio')
await send('Page.navigate', { url: `${WEB}/admin/ajustes` })
await waitFor(`!!document.querySelector('[data-testid=updates-card]') && document.querySelector('[data-testid=updates-card]').innerText.includes('Versión instalada')`, 'tarjeta de actualizaciones')

// 1. Buscar
if (!(await clic('Buscar ahora'))) fail('No está el botón «Buscar ahora»')
await waitFor(`document.querySelector('[data-testid=updates-card]').innerText.includes('2099.12.31-prueba')`, 'ofrece la versión nueva')
await waitFor(`[...document.querySelectorAll('[data-testid=updates-card] button')].some((b) => b.textContent.includes('Descargar versión nueva') && !b.disabled)`, 'botón Descargar versión nueva (activo)')
await shot('1_hay_version_nueva')

// 2. Descargar con barra
if (!(await clic('Descargar versión nueva'))) fail('No se pudo pulsar «Descargar versión nueva»')
const avances = new Set()
for (let t = 0; t < 150; t++) {
  const v = await ev(`Number(document.querySelector('.update-bar')?.getAttribute('aria-valuenow') ?? -1)`)
  if (v >= 0) avances.add(v)
  if (t === 6) await shot('2_descargando')
  if ((await tarjeta()).includes('Descargada y verificada')) break
  await sleep(200)
}
if (!(await tarjeta()).includes('Descargada y verificada')) fail('La descarga no terminó', { tarjeta: await tarjeta(), avances: [...avances] })
const avancesIntermedios = [...avances].filter((v) => v > 0 && v < 100)
if (avancesIntermedios.length < 2) fail('La barra no mostró el avance', { avances: [...avances] })
if (!rangos.every((r) => r.startsWith('bytes=')) || rangos.length < 3) fail('La descarga no fue por pedazos', { rangos })
await shot('3_descargada')

// 3. Instalar: confirmación dentro de la tarjeta, sin ventanas del navegador
await waitFor(`[...document.querySelectorAll('[data-testid=updates-card] button')].some((b) => b.textContent.includes('Instalar ahora') && !b.disabled)`, 'botón Instalar ahora')
if (!(await clic('Instalar ahora'))) fail('No se pudo pulsar «Instalar ahora»')
await waitFor(`document.querySelector('[data-testid=updates-card]').innerText.includes('¿Instalar la versión')`, 'confirmación en la tarjeta')
await shot('4_confirmar')
if (!(await clic('Sí, instalar ahora'))) fail('No se pudo pulsar «Sí, instalar ahora»')
await waitFor(`document.querySelector('[data-testid=updates-card]').innerText.includes('Instalando la versión')`, 'etapas de la instalación')
await shot('5_instalando')
if (dialogos > 0) fail('Se abrió una ventana del navegador (confirm/alert): todo debe pasar dentro de la tarjeta')

// 4. La «tarea de Windows»: usa el archivo ya descargado y termina bien
const pedidosAntes = rangos.length
const preparado = await artisan('--preparar')
if (!preparado.includes('VERSION=2099.12.31-prueba')) fail('La tarea no encontró la actualización pedida', { preparado })
if (rangos.length !== pedidosAntes) fail('La tarea volvió a descargar el paquete en vez de usar el ya descargado', { rangos })
await artisan('--terminar=ok', '--mensaje=UndreoCol quedó en la versión 2099.12.31-prueba. Los datos se comprobaron iguales a los de antes.', '--intentada=2099.12.31-prueba')
await waitFor(`document.querySelector('[data-testid=updates-card]').innerText.includes('¡Listo!')`, '«¡Listo!» al terminar', 30000)
await waitFor(`[...document.querySelectorAll('[data-testid=updates-card] button')].some((b) => b.textContent.includes('Recargar'))`, 'botón Recargar')
await shot('6_listo')
if ((await tarjeta()).includes('Sin conexión con el servidor de actualizaciones')) fail('Quedó un aviso de «sin conexión» que no corresponde', { tarjeta: await tarjeta() })

const result = { ok: consoleErrors.length === 0, avancesIntermedios, pedazos: rangos.length, dialogos, consoleErrors }
console.log(JSON.stringify(result, null, 2))
ws.close(); proc.kill('SIGKILL'); servidor.close()
process.exit(result.ok ? 0 : 1)
