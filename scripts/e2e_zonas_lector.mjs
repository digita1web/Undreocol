// Prueba de punta a punta: el administrador ESCRIBE una zona nueva al crear un lector.
//
// Montaje: versión COMPILADA (`npm run build && npx vite preview --port 4173`, proxy /api hacia
// :8000) y backend sobre una base LIMPIA (sin zonas).
//
// Escenario:
//  1. En una base sin zonas, el formulario «Agregar lector» NO muestra zonas de ejemplo
//     (nada de Dusun / RW / RT / Tanjungsari).
//  2. «Crear zona nueva» viene con el sector «Limonar» y el municipio Soacha, Cundinamarca.
//  3. Escribe zona, manzana y barrio → «Crear y agregar» → queda como zona asignada.
//  4. «Guardar lector» → el lector aparece en la tabla con esa zona.
//
// Uso: ADMIN_PASS=... node scripts/e2e_zonas_lector.mjs /tmp/capturas   (sale con 1 si algo falla)
import { spawn } from 'node:child_process'
import { rmSync, mkdirSync, writeFileSync } from 'node:fs'

const outDir = process.argv[2] ?? '/tmp/e2e-zonas'
const API = process.env.API_BASE ?? 'http://127.0.0.1:8000/api'
const WEB = process.env.PREVIEW_BASE ?? 'http://127.0.0.1:4173'
const ADMIN_PASS = process.env.ADMIN_PASS ?? ''
const ADMIN_NEW_PASS = process.env.ADMIN_NEW_PASS ?? 'Admin-Zonas-1'
const BIN = process.env.CHROME_BIN ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`
const PORT = 9338
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let proc = null
const fail = (msg, extra = {}) => { console.log(JSON.stringify({ ok: false, error: msg, ...extra }, null, 2)); proc?.kill('SIGKILL'); process.exit(1) }

async function api(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(`${API}${path}`, { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) fail(`API ${method} ${path} -> ${res.status}`, { json })
  return json
}
const first = await api('/auth/login', { method: 'POST', body: { login: 'admin', password: ADMIN_PASS } })
let pass = ADMIN_PASS
if (first.must_change_password) {
  await api('/auth/change-password', { token: first.token, method: 'POST', body: { current_password: ADMIN_PASS, password: ADMIN_NEW_PASS, password_confirmation: ADMIN_NEW_PASS } })
  pass = ADMIN_NEW_PASS
}
const adminToken = (await api('/auth/login', { method: 'POST', body: { login: 'admin', password: pass } })).token
const before = (await api('/admin/regions', { token: adminToken })).data
if (before.length) fail('La base debe estar LIMPIA (sin zonas)', { zonas: before.length })

if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true, () => false)) fail(`El puerto ${PORT} ya está en uso.`)
mkdirSync(outDir, { recursive: true })
rmSync(`${outDir}/profile-zonas`, { recursive: true, force: true })
proc = spawn(BIN, [`--remote-debugging-port=${PORT}`, '--no-sandbox', '--window-size=1366,1000', '--no-proxy-server', `--user-data-dir=${outDir}/profile-zonas`, 'about:blank'], { stdio: 'ignore' })
let ws
for (let i = 0; i < 40 && !ws; i++) {
  try { const page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page'); if (page) ws = new WebSocket(page.webSocketDebuggerUrl) } catch { await sleep(250) }
}
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0
const pending = new Map()
const consoleErrors = []
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data)
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id) }
  if (msg.method === 'Runtime.exceptionThrown') consoleErrors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
})
const send = (method, params = {}) => new Promise((r) => { const mid = ++id; pending.set(mid, r); ws.send(JSON.stringify({ id: mid, method, params })) })
const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value
const text = () => ev('document.body.innerText')
const shot = async (name) => writeFileSync(`${outDir}/${name}.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
const waitFor = async (expr, what, ms = 15000) => {
  for (let t = 0; t < ms; t += 250) { if (await ev(expr)) return; await sleep(250) }
  await shot('error_timeout')
  fail(`Timeout esperando: ${what}`, { screen: (await text())?.slice(0, 900), consoleErrors })
}
const SET = `const setVal = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) };`
const clickButton = (label) => ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().includes(${JSON.stringify(label)})); if (!b || b.disabled) return false; b.click(); return true })()`)
const fillByLabel = (label, value) => ev(`(() => { ${SET} const l = [...document.querySelectorAll('.modal label')].find((x) => x.firstChild?.textContent?.trim() === ${JSON.stringify(label)} || x.textContent.trim().startsWith(${JSON.stringify(label)})); const i = l?.querySelector('input'); if (!i) return false; setVal(i, ${JSON.stringify(value)}); return true })()`)

await send('Page.enable'); await send('Runtime.enable')
await send('Page.navigate', { url: `${WEB}/login` })
await waitFor('!!document.querySelector("#login-password")', 'formulario de login')
await ev(`(() => { ${SET} setVal(document.querySelector('input[autocomplete=username]'), 'admin'); setVal(document.querySelector('#login-password'), ${JSON.stringify(pass)}); document.querySelector('form').requestSubmit() })()`)
await waitFor(`location.pathname.startsWith('/admin')`, 'ingreso del administrador')
await send('Page.navigate', { url: `${WEB}/admin/lectores` })
await waitFor(`[...document.querySelectorAll('button')].some((b) => b.textContent.includes('Agregar lector'))`, 'página de lectores')

// 1. Sin zonas de ejemplo
await clickButton('Agregar lector')
await waitFor(`!!document.querySelector('.modal')`, 'formulario del lector')
const modal1 = await ev(`document.querySelector('.modal').innerText`)
if (/Dusun|RW|\bRT\b|Tanjungsari|Cikawung|Password Login|No\. HP/.test(modal1)) fail('El formulario muestra texto indonesio', { modal1 })
if (/Sector 1|Zona 5|Manzana 1/.test(modal1)) fail('El formulario muestra zonas de ejemplo en una base limpia', { modal1 })

// 2. Valores por defecto de la zona nueva
await clickButton('Crear zona nueva')
await waitFor(`!!document.querySelector('#officer-new-sector')`, 'panel de zona nueva')
const sectorDefault = await ev(`document.querySelector('.new-zone-box input[list=officer-new-sector]').value`)
if (sectorDefault !== 'Limonar') fail('El sector por defecto debe ser Limonar', { sectorDefault })
if (!(await ev(`document.querySelector('.new-zone-box').innerText.includes('Soacha, Cundinamarca')`))) fail('Falta el municipio Soacha, Cundinamarca')

// 3. Escribir la zona nueva
for (const [label, value] of [['Zona', 'Zona 1'], ['Manzana', 'Manzana 7'], ['Barrio', 'El Limonar']]) {
  const ok = await ev(`(() => { ${SET} const l = [...document.querySelectorAll('.new-zone-box label')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(label)})); const i = l?.querySelector('input'); if (!i) return false; setVal(i, ${JSON.stringify(value)}); return true })()`)
  if (!ok) fail(`No se encontró el campo ${label}`)
}
await sleep(200)
await clickButton('Crear y agregar')
await waitFor(`document.querySelector('.selected-area-list')?.innerText.includes('Limonar / Zona 1 / Manzana 7 - El Limonar')`, 'la zona nueva como zona asignada')
const regions = (await api('/admin/regions', { token: adminToken })).data
if (regions.length !== 1) fail('Debía crearse exactamente 1 manzana', { regions })

// 4. Guardar el lector
await ev(`(() => { ${SET} const f = (n, v) => { const l = [...document.querySelectorAll('.modal-grid > label')].find((x) => x.firstChild?.textContent?.trim() === n); setVal(l.querySelector('input'), v) }; f('Nombre', 'Lector Limonar'); f('Usuario', 'lector_limonar'); f('Celular', '3001112233') })()`)
await sleep(200)
await shot('formulario_lector')
await clickButton('Guardar lector')
await waitFor(`document.body.innerText.includes('lector_limonar') && !document.querySelector('.modal')?.innerText.includes('Guardar lector')`, 'el lector guardado en la tabla')
const officers = (await api('/admin/officers', { token: adminToken })).data ?? []
const saved = officers.find((o) => o.username === 'lector_limonar')
if (!saved) fail('El lector no quedó guardado en el servidor', { officers })
await shot('lectores_final')
const finalText = await text()
if (/Dusun|\bRW\b|Tanjungsari/.test(finalText)) fail('La pantalla final muestra texto indonesio', { finalText: finalText.slice(0, 800) })
if (consoleErrors.length) fail('Errores de consola', { consoleErrors })

console.log(JSON.stringify({ ok: true, zona: 'Limonar / Zona 1 / Manzana 7 - El Limonar', lector: saved.username }, null, 2))
proc.kill('SIGKILL')
