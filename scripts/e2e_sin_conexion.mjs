// Prueba de punta a punta de la lectura SIN CONEXIÓN, en navegador real.
//
// Requiere la versión COMPILADA del frontend (el service worker no existe en
// modo desarrollo): `npm run build && npx vite preview --port 4173` (el proxy
// /api apunta al backend en :8000) y el backend sobre una base LIMPIA.
//
// Escenario:
//  1. Prepara por la API: zona, lector y 3 suscriptores.
//  2. El lector entra con señal (la ruta queda guardada en el celular).
//  3. Se CORTA la red y se RECARGA la página: la app debe abrir igual.
//  4. Registra 3 lecturas sin conexión (quedan en la cola del celular).
//  5. "Otro dispositivo" registra una lectura para el 3.er suscriptor.
//  6. Vuelve la red: se sincroniza sola.
//  Verifica: 2 lecturas creadas una sola vez, 1 conflicto sin sobrescribir,
//  el conflicto visible para el administrador y la cola del celular en orden.
//
// Uso: ADMIN_PASS=... node scripts/e2e_sin_conexion.mjs /tmp/capturas
import { spawn } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'

const outDir = process.argv[2] ?? '/tmp/e2e-offline'
const API = process.env.API_BASE ?? 'http://127.0.0.1:8000/api'
const WEB = process.env.PREVIEW_BASE ?? 'http://127.0.0.1:4173'
const ADMIN_PASS = process.env.ADMIN_PASS ?? ''
const ADMIN_NEW_PASS = process.env.ADMIN_NEW_PASS ?? 'Admin-Offline-1'
const READER_PASS = 'Lector-Offline-1'
const BIN = process.env.CHROME_BIN ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const fail = (msg, extra = {}) => { console.log(JSON.stringify({ ok: false, error: msg, ...extra }, null, 2)); process.exit(1) }

async function api(path, { token, method = 'GET', body, expect } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'Idempotency-Key': `e2e-${Date.now()}-${Math.random()}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => ({}))
  if (expect ? res.status !== expect : !res.ok) fail(`API ${method} ${path} -> ${res.status}`, { json })
  return json
}
const login = async (user, pass) => (await api('/auth/login', { method: 'POST', body: { login: user, password: pass } }))

// ---------- 1. Setup por la API ----------
let adminLogin = await login('admin', ADMIN_PASS)
if (adminLogin.must_change_password) {
  await api('/auth/change-password', { token: adminLogin.token, method: 'POST', body: { current_password: ADMIN_PASS, password: ADMIN_NEW_PASS, password_confirmation: ADMIN_NEW_PASS } })
}
const admin = adminLogin.token
const sector = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Sector Off', type: 'dusun' } })).data.id
const zona = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Zona Off', code: 'Zona Off', type: 'rw', parent_id: sector } })).data.id
const manzana = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Manzana Off', code: 'Manzana Off', kampung: 'Barrio Off', type: 'rt', parent_id: zona } })).data.id
const created = await api('/admin/officers', { token: admin, method: 'POST', body: { name: 'Lector Offline', phone: '3001110000', username: 'lector_off', status: 'aktif', region_ids: [manzana] } })
const readerLogin = await login('lector_off', created.temporary_password)
await api('/auth/change-password', { token: readerLogin.token, method: 'POST', body: { current_password: created.temporary_password, password: READER_PASS, password_confirmation: READER_PASS } })
const customers = []
for (const name of ['Casa Uno', 'Casa Dos', 'Casa Tres']) {
  const c = await api('/admin/customers', { token: admin, method: 'POST', body: { name, address: `Calle ${name}`, rt_id: manzana, status: 'aktif' } })
  customers.push({ id: c.id ?? c.data?.id, code: c.customer_code ?? c.data?.customer_code, name })
}
const { month, year } = (await api('/admin/settings', { token: admin })).data.settings.billing_period

// ---------- Navegador ----------
rmSync(`${outDir}/profile`, { recursive: true, force: true })
const proc = spawn(BIN, ['--remote-debugging-port=9335', '--no-sandbox', '--window-size=1280,1000', `--user-data-dir=${outDir}/profile`, 'about:blank'], { stdio: 'ignore' })
let ws
for (let i = 0; i < 40 && !ws; i++) {
  try { const page = (await (await fetch('http://127.0.0.1:9335/json')).json()).find((t) => t.type === 'page'); if (page) ws = new WebSocket(page.webSocketDebuggerUrl) } catch { await sleep(250) }
}
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0
const pending = new Map()
const consoleErrors = []
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data)
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id) }
  if (msg.method === 'Runtime.exceptionThrown') consoleErrors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
  // React render errors are reported through console.error; network failures while offline are expected.
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    const line = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ')
    if (!/Failed to fetch|ERR_INTERNET_DISCONNECTED|NetworkError|net::/i.test(line)) consoleErrors.push(line)
  }
})
const send = (method, params = {}) => new Promise((r) => { const mid = ++id; pending.set(mid, r); ws.send(JSON.stringify({ id: mid, method, params })) })
const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value
const text = () => ev('document.body.innerText')
const waitFor = async (expr, what, ms = 15000) => { for (let t = 0; t < ms; t += 250) { if (await ev(expr)) return; await sleep(250) } fail(`Timeout esperando: ${what}`, { screen: (await text())?.slice(0, 600), consoleErrors }) }
const shot = async (name) => writeFileSync(`${outDir}/${name}.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
const SET = `const setVal = (el, v) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) };`
const setOffline = (offline) => send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable')

// ---------- 2. Ingreso con señal ----------
await send('Page.navigate', { url: `${WEB}/login` })
await waitFor('!!document.querySelector("#login-password")', 'formulario de login')
await ev(`(() => { ${SET} setVal(document.querySelector('input[autocomplete=username]'), 'lector_off'); setVal(document.querySelector('#login-password'), ${JSON.stringify(READER_PASS)}); document.querySelector('form button[type=submit]').click() })()`)
await waitFor('location.pathname === "/lector/inicio"', 'inicio del lector')
await waitFor('navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)', 'service worker activo')
await send('Page.navigate', { url: `${WEB}/lector/lectura` })
await waitFor(`document.body.innerText.includes('Casa Uno')`, 'ruta descargada (suscriptores en la lectura)')
await waitFor('!!navigator.serviceWorker.controller', 'página controlada por el service worker', 20000)

// ---------- 3. Sin red + recarga ----------
await setOffline(true)
await send('Page.reload', { ignoreCache: false })
await waitFor(`document.body.innerText.includes('Sin conexión')`, 'la app abrió sin red y muestra "Sin conexión"', 20000)
await send('Page.navigate', { url: `${WEB}/lector/lectura` })
await waitFor(`document.body.innerText.includes('Casa Uno')`, 'suscriptores desde el celular, sin red', 20000)
await shot('1_sin_red_lectura')

// ---------- 4. Tres lecturas sin conexión ----------
const readings = [[customers[0], 15], [customers[1], 22], [customers[2], 30]]
for (const [customer, value] of readings) {
  await ev(`(() => { ${SET}
    const select = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent.includes(${JSON.stringify(customer.name)})))
    const option = [...select.options].find((o) => o.textContent.includes(${JSON.stringify(customer.name)}))
    setVal(select, option.value) })()`)
  await sleep(300)
  await ev(`(() => { ${SET} setVal(document.querySelector('input[placeholder="Número que marca el medidor"]'), '${value}') })()`)
  await sleep(200)
  const clicked = await ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Guardar y generar factura')); if (!b || b.disabled) return false; b.click(); return true })()`)
  if (!clicked) fail(`No se pudo guardar la lectura de ${customer.name} sin conexión`, { screen: (await text()).slice(0, 600) })
  await waitFor(`document.body.innerText.includes('Lectura de ${customer.name} guardada') || location.pathname === '/lector/inicio'`, `confirmación de ${customer.name}`)
}
await waitFor(`document.body.innerText.includes('3 por enviar')`, 'indicador "3 por enviar"')
// The dashboard must render without network (and count the queued readings).
await send('Page.navigate', { url: `${WEB}/lector/inicio` })
await waitFor(`document.body.innerText.includes('Lecturas pendientes') && document.body.innerText.includes('3 por enviar')`, 'tablero del lector sin red', 20000)
await sleep(1200) // let the page-enter animation finish before the screenshot
const dashboardText = await text()
if (/Budi Santoso|Petugas Penagih/.test(dashboardText)) fail('Se muestra el perfil de demostración')
await shot('2_tres_en_cola')

// ---------- 5. Otro dispositivo lee el 3.er suscriptor ----------
const other = await login('lector_off', READER_PASS)
await api('/petugas/meter-readings', { token: other.token, method: 'POST', body: { customer_id: customers[2].id, previous_meter: 0, current_meter: 28, period_month: month, period_year: year }, expect: 201 })

// ---------- 6. Vuelve la red ----------
await setOffline(false)
// Final state: nothing left to send and one reading under review (the conflict).
await waitFor(`document.body.innerText.includes('1 por revisar')`, 'sincronización automática terminada al volver la red', 30000)
await send('Page.navigate', { url: `${WEB}/lector/sincronizacion` })
await waitFor(`document.body.innerText.includes('Casa Tres')`, 'conflicto visible en Sincronización')
await shot('3_sincronizacion')

// ---------- Verificación en el servidor ----------
const adminNow = (await login('admin', adminLogin.must_change_password ? ADMIN_NEW_PASS : ADMIN_PASS)).token
const officerDetail = (await api(`/admin/officers/${created.id}`, { token: adminNow })).data
const byCustomer = Object.fromEntries(customers.map((c) => [c.name, officerDetail.readings.filter((r) => r.customer_code === c.code)]))
const conflicts = (await api('/admin/meter-reading-conflicts', { token: adminNow })).data
const phoneQueue = await ev(`new Promise((resolve) => { const r = indexedDB.open('undrecol-offline'); r.onsuccess = () => { const q = r.result.transaction('queue').objectStore('queue').getAll(); q.onsuccess = () => resolve(q.result.map((i) => ({ name: i.customerName, status: i.status }))) } })`)

const result = {
  ok: byCustomer['Casa Uno'].length === 1 && byCustomer['Casa Uno'][0].current_meter === 15
    && byCustomer['Casa Dos'].length === 1 && byCustomer['Casa Dos'][0].current_meter === 22
    && byCustomer['Casa Tres'].length === 1 && byCustomer['Casa Tres'][0].current_meter === 28
    && conflicts.length === 1 && conflicts[0].phone.current_meter === 30 && conflicts[0].existing.current_meter === 28
    && phoneQueue.length === 1 && phoneQueue[0].status === 'conflict'
    && consoleErrors.length === 0,
  readings: Object.fromEntries(Object.entries(byCustomer).map(([k, v]) => [k, v.map((r) => r.current_meter)])),
  conflicts: conflicts.map((c) => ({ customer: c.customer_name, phone: c.phone.current_meter, existing: c.existing?.current_meter })),
  phoneQueue,
  consoleErrors,
}
console.log(JSON.stringify(result, null, 2))
ws.close(); proc.kill()
process.exit(result.ok ? 0 : 1)
