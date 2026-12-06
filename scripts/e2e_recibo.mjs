// Prueba de punta a punta de «ENVIAR RECIBO» por WhatsApp y correo (fase 2).
//
// Mismo montaje que e2e_autorizacion.mjs: versión COMPILADA (`npm run build && npx vite preview
// --port 4173`, proxy /api hacia :8000) y backend sobre una base LIMPIA.
//
// Escenario:
//  1. Por la API: lector, 3 suscriptores con autorización (de palabra) y lectura en uno.
//  2. Con señal: el recibo muestra lecturas, valor del servidor, fecha límite y medios de pago;
//     «Enviar por WhatsApp» abre wa.me con el celular y el texto; la oficina recibe la constancia.
//  3. Reenviar pide confirmación (un toque no reenvía; el segundo sí).
//  4. «Enviar por correo» abre mailto: con asunto y cuerpo.
//  5. Sin lectura del mes: no ofrece enviar.
//  6. SIN RED, con la lectura aún en el celular: el valor se calcula en campo (consumo × tarifa +
//     cargo fijo) y se avisa; la constancia queda en la cola y se envía sola al volver la red.
//
// Uso: ADMIN_PASS=... node scripts/e2e_recibo.mjs /tmp/capturas   (sale con 1 si algo falla)

import { spawn } from 'node:child_process'
import { rmSync, mkdirSync, writeFileSync } from 'node:fs'

const outDir = process.argv[2] ?? '/tmp/e2e-recibo'
const API = process.env.API_BASE ?? 'http://127.0.0.1:8000/api'
const WEB = process.env.PREVIEW_BASE ?? 'http://127.0.0.1:4173'
const ADMIN_PASS = process.env.ADMIN_PASS ?? ''
const ADMIN_NEW_PASS = process.env.ADMIN_NEW_PASS ?? 'Admin-Recibo-1'
const READER = 'lector_rec'
const READER_PASS = 'Lector-Recibo-1'
const BIN = process.env.CHROME_BIN ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`
const PORT = 9337
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let proc = null
const fail = (msg, extra = {}) => { console.log(JSON.stringify({ ok: false, error: msg, ...extra }, null, 2)); proc?.kill('SIGKILL'); process.exit(1) }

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
const login = (user, pass) => api('/auth/login', { method: 'POST', body: { login: user, password: pass } })
const uuid = () => crypto.randomUUID()

// ---------- 1. Preparación por la API ----------
const adminLogin = await login('admin', ADMIN_PASS)
if (adminLogin.must_change_password) {
  await api('/auth/change-password', { token: adminLogin.token, method: 'POST', body: { current_password: ADMIN_PASS, password: ADMIN_NEW_PASS, password_confirmation: ADMIN_NEW_PASS } })
}
const admin = (await login('admin', adminLogin.must_change_password ? ADMIN_NEW_PASS : ADMIN_PASS)).token
const sector = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Sector Rec', type: 'dusun' } })).data.id
const zona = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Zona Rec', code: 'Zona Rec', type: 'rw', parent_id: sector } })).data.id
const manzana = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Manzana Rec', code: 'Manzana Rec', kampung: 'Barrio Rec', type: 'rt', parent_id: zona } })).data.id
const created = await api('/admin/officers', { token: admin, method: 'POST', body: { name: 'Lector Recibo', phone: '3002220000', username: READER, status: 'aktif', region_ids: [manzana] } })
const first = await login(READER, created.temporary_password)
await api('/auth/change-password', { token: first.token, method: 'POST', body: { current_password: created.temporary_password, password: READER_PASS, password_confirmation: READER_PASS } })
const reader = (await login(READER, READER_PASS)).token

const customers = {}
for (const [name, phone, email] of [['Casa Recibo', '3001234567', 'casa.recibo@correo.com'], ['Casa Sin Lectura', '3007654321', null], ['Casa Sin Red', '3015556666', null]]) {
  const c = await api('/admin/customers', { token: admin, method: 'POST', body: { name, address: `Calle ${name}`, rt_id: manzana, status: 'aktif', document_number: String(10000000 + (Date.now() % 80000000) + (globalThis.__cc = (globalThis.__cc ?? 0) + 1)) } })
  const id = c.id ?? c.data?.id
  await api('/petugas/consents', { token: reader, method: 'POST', expect: 201, body: { client_uuid: uuid(), customer_id: id, method: 'verbal', witness_name: 'Testigo Prueba', phone, email, text_version: 'v1' } })
  customers[name] = { code: c.customer_code ?? c.data?.customer_code, email, id, phone }
}
const settings = (await api('/admin/settings', { token: admin })).data.settings
const { month, year } = settings.billing_period
const period = `${year}-${String(month).padStart(2, '0')}`
await api('/petugas/meter-readings', { token: reader, method: 'POST', body: { customer_id: customers['Casa Recibo'].id, previous_meter: 100, current_meter: 112, period_month: month, period_year: year } })
const dashboard = (await api('/petugas/dashboard', { token: reader })).data
const routeRow = async (name) => {
  const page = await api('/petugas/customers?per_page=100', { token: reader })
  return (page.data ?? []).find((c) => c.backendId === customers[name].id)
}
const serverAmount = (await routeRow('Casa Recibo')).billAmount
const serverLateFee = (await routeRow('Casa Recibo')).lateFeeAmount ?? 0
// Misma regla del servidor: recargo pasado el final del día límite.
const dueDate = new Date(year, month - 1, Math.min(dashboard.due_day, new Date(year, month, 0).getDate()), 23, 59, 59, 999)
const pastDue = new Date() > dueDate
if (!(serverAmount > 0)) fail('La factura de Casa Recibo no tiene valor', { serverAmount })
const money = (n) => `$ ${new Intl.NumberFormat('es-CO').format(Math.round(n))}`

// ---------- Navegador ----------
if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true, () => false)) fail(`El puerto ${PORT} ya está en uso. Ciérrelo y repita.`)
mkdirSync(outDir, { recursive: true })
rmSync(`${outDir}/profile-recibo`, { recursive: true, force: true })
proc = spawn(BIN, [`--remote-debugging-port=${PORT}`, '--no-sandbox', '--window-size=420,900', '--no-proxy-server', `--user-data-dir=${outDir}/profile-recibo`, 'about:blank'], { stdio: 'ignore' })
let ws
for (let i = 0; i < 40 && !ws; i++) {
  try { const page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page'); if (page) ws = new WebSocket(page.webSocketDebuggerUrl) } catch { await sleep(250) }
}
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0
const pending = new Map()
const consoleErrors = []
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data)
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id) }
  if (msg.method === 'Runtime.exceptionThrown') consoleErrors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    const line = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ')
    if (!/Failed to fetch|ERR_INTERNET_DISCONNECTED|NetworkError|net::|status of 4\d\d/i.test(line)) consoleErrors.push(line)
  }
})
const send = (method, params = {}) => new Promise((r) => { const mid = ++id; pending.set(mid, r); ws.send(JSON.stringify({ id: mid, method, params })) })
const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value
const text = () => ev('document.body.innerText')
const shot = async (name) => (await ev(`(() => { document.querySelector('.contact-card')?.scrollIntoView({ block: 'start' }); return true })()`), await sleep(150), writeFileSync(`${outDir}/${name}.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')))
const waitFor = async (expr, what, ms = 15000) => {
  for (let t = 0; t < ms; t += 250) { if (await ev(expr)) return; await sleep(250) }
  await shot('error_timeout')
  fail(`Timeout esperando: ${what}`, { screen: (await text())?.slice(0, 900), consoleErrors })
}
const SET = `const setVal = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) };`
const setOffline = (offline) => send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
const clickButton = (label) => ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b || b.disabled) return false; b.click(); return true })()`)
// window.open se reemplaza: la prueba guarda la dirección en vez de abrir WhatsApp o el correo.
const trapOpen = () => ev(`(() => { window.__opened = []; window.open = (url) => { window.__opened.push(url); return null }; return true })()`)
const opened = () => ev('window.__opened ?? []')
const storeCount = (store) => ev(`new Promise((resolve) => { const r = indexedDB.open('undreocol-offline'); r.onsuccess = () => { const q = r.result.transaction(${JSON.stringify(store)}).objectStore(${JSON.stringify(store)}).count(); q.onsuccess = () => resolve(q.result) } })`)
async function openDetail(name) {
  await send('Page.navigate', { url: `${WEB}/lector/suscriptores` })
  await waitFor(`document.body.innerText.includes(${JSON.stringify(name)})`, `lista con ${name}`)
  await ev(`(() => { const row = [...document.querySelectorAll('tr')].find((r) => r.innerText.includes(${JSON.stringify(name)})); row.querySelector('button').click() })()`)
  await waitFor(`document.body.innerText.includes('Contacto del suscriptor')`, `detalle de ${name}`)
  await trapOpen()
}
const preview = async () => {
  await ev(`(() => { const d = document.querySelector('.receipt-preview'); if (d) d.open = true })()`)
  return await ev(`document.querySelector('.receipt-preview pre')?.innerText ?? ''`)
}

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('DOM.enable')

// ---------- 2. Ingreso con señal ----------
await send('Page.navigate', { url: `${WEB}/login` })
await waitFor('!!document.querySelector("#login-password")', 'formulario de login')
await ev(`(() => { ${SET} setVal(document.querySelector('input[autocomplete=username]'), ${JSON.stringify(READER)}); setVal(document.querySelector('#login-password'), ${JSON.stringify(READER_PASS)}); document.querySelector('form button[type=submit]').click() })()`)
await waitFor('location.pathname === "/lector/inicio"', 'inicio del lector')
await waitFor('navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)', 'service worker activo')
await sleep(1500)

// ---------- 3. Recibo con señal: contenido y WhatsApp ----------
await openDetail('Casa Recibo')
await waitFor(`!!document.querySelector('.receipt-share')`, 'panel «Enviar recibo»')
const textOnline = await preview()
for (const part of ['Casa Recibo', 'Lectura anterior: 100 m³', 'Lectura actual: 112 m³', 'Consumo: 12 m³', `Valor a pagar: ${money(serverAmount)}`, 'Fecha límite', 'Nequi']) {
  if (!textOnline.includes(part)) fail(`El recibo no dice «${part}»`, { textOnline })
}
if (serverLateFee > 0 && !textOnline.includes(`Incluye recargo por mora: ${money(serverLateFee)}`)) fail('El recibo no explica el recargo por mora', { textOnline, serverLateFee })
if (/calculado en campo/.test(textOnline)) fail('Con la factura del servidor no debe decir «calculado en campo»', { textOnline })
await shot('1_recibo_con_senal')
if (!(await clickButton('Enviar por WhatsApp'))) fail('No está el botón «Enviar por WhatsApp»')
await waitFor(`(window.__opened ?? []).length === 1`, 'se abre WhatsApp')
const waUrl = (await opened())[0]
if (!waUrl.startsWith('https://wa.me/573001234567?text=')) fail('WhatsApp no se abre con el celular del suscriptor', { waUrl })
const waText = decodeURIComponent(waUrl.split('?text=')[1])
if (!waText.includes(`*Valor a pagar: ${money(serverAmount)}*`)) fail('El texto de WhatsApp no lleva el valor en negrilla', { waText })
await waitFor(`document.body.innerText.includes('Ya se envió por WhatsApp')`, 'aviso «Ya se envió»')
for (let t = 0; t < 40 && (await routeRow('Casa Recibo')).lastReceiptShare?.channel !== 'whatsapp'; t++) await sleep(500)
const shareOnServer = (await routeRow('Casa Recibo')).lastReceiptShare
if (shareOnServer?.channel !== 'whatsapp' || shareOnServer.period !== period) fail('La oficina no recibió la constancia del envío', { shareOnServer })
await shot('2_enviado_whatsapp')

// ---------- 4. Reenviar pide confirmación ----------
await clickButton('Enviar por WhatsApp')
await waitFor(`document.body.innerText.includes('Este recibo ya se envió')`, 'pide confirmar el reenvío')
if ((await opened()).length !== 1) fail('Un solo toque no debe reenviar')
await shot('3_confirmar_reenvio')
await clickButton('Enviar por WhatsApp')
await waitFor(`(window.__opened ?? []).length === 2`, 'el segundo toque reenvía')

// ---------- 5. Correo ----------
await clickButton('Enviar por correo') // ya se envió este periodo (por WhatsApp): pide confirmar
await clickButton('Enviar por correo')
await waitFor(`(window.__opened ?? []).length === 3`, 'se abre el correo')
const mailUrl = (await opened())[2]
if (!mailUrl.startsWith('mailto:casa.recibo@correo.com?subject=') || !decodeURIComponent(mailUrl).includes('Valor a pagar')) fail('El correo no se abre con la dirección, el asunto y el recibo', { mailUrl })
if (decodeURIComponent(mailUrl).includes('*Valor')) fail('El correo no debe llevar las marcas de negrilla de WhatsApp')
// Con señal, las 3 constancias (WhatsApp, reenvío y correo) salen solas de la cola. Se espera
// antes de cambiar de pantalla: recargar en el mismo instante dejaba la última para la
// siguiente sincronización (no se pierde, pero la prueba corta la red enseguida).
await waitFor(`new Promise((resolve) => { const r = indexedDB.open('undreocol-offline'); r.onsuccess = () => { const q = r.result.transaction('shares').objectStore('shares').count(); q.onsuccess = () => resolve(q.result === 0) } })`, 'las constancias con señal salen de la cola', 20000)

// ---------- 6. Sin lectura del mes ----------
await openDetail('Casa Sin Lectura')
await waitFor(`document.body.innerText.includes('primero registre la lectura')`, 'aviso de registrar la lectura primero')
if (await ev(`[...document.querySelectorAll('button')].some((b) => b.textContent.includes('Enviar por'))`)) fail('Sin lectura del mes no debe ofrecer enviar')

// ---------- 7. SIN RED, con la lectura todavía en el celular ----------
await setOffline(true)
const sinRed = customers['Casa Sin Red']
await ev(`new Promise((resolve) => { const r = indexedDB.open('undreocol-offline'); r.onsuccess = () => { const now = new Date().toISOString(); const tx = r.result.transaction('queue', 'readwrite'); tx.objectStore('queue').put({ attempts: 0, clientUuid: crypto.randomUUID(), createdAt: now, currentMeter: 130, customerBackendId: ${sinRed.id}, customerId: ${JSON.stringify(sinRed.code)}, customerName: 'Casa Sin Red', owner: ${JSON.stringify(READER)}, periodMonth: ${month}, periodYear: ${year}, previousMeter: 120, recordedAt: now, status: 'pending', updatedAt: now }); tx.oncomplete = () => resolve(true) } })`)
await openDetail('Casa Sin Red')
await waitFor(`!!document.querySelector('.receipt-share')`, 'panel «Enviar recibo» sin red')
const expected = 10 * dashboard.water_rate_per_m3 + dashboard.admin_fee + (pastDue ? dashboard.late_fee : 0)
const textOffline = await preview()
if (pastDue && !textOffline.includes(`Incluye recargo por mora: ${money(dashboard.late_fee)}`)) fail('Sin red y pasada la fecha límite, el recibo debe sumar y explicar el recargo', { textOffline })
if (!textOffline.includes(`Valor a pagar: ${money(expected)}`) || !textOffline.includes('Valor calculado en campo')) fail('Sin red, el valor debe calcularse en campo y avisarlo', { textOffline, expected })
await shot('4_recibo_sin_red')
await clickButton('Enviar por WhatsApp')
await waitFor(`(window.__opened ?? []).length === 1`, 'WhatsApp sin red')
await waitFor(`document.body.innerText.includes('Ya se envió por WhatsApp')`, 'aviso «Ya se envió» sin red')
for (let t = 0; t < 20 && (await storeCount('shares')) !== 1; t++) await sleep(250) // se guarda justo después de abrir WhatsApp
const sharesInPhone = () => ev(`new Promise((resolve) => { const r = indexedDB.open('undreocol-offline'); r.onsuccess = () => { const q = r.result.transaction('shares').objectStore('shares').getAll(); q.onsuccess = () => resolve(q.result.map((i) => ({ channel: i.channel, customer: i.customerId, attempts: i.attempts, message: i.message ?? null }))) } })`)
if ((await storeCount('shares')) !== 1) fail('Sin red, la constancia debe quedar en la cola del celular', { shares: await sharesInPhone(), queue: await storeCount('queue') })
await sleep(1500) // sin red, la sincronización automática no debe sacarla de la cola
if ((await storeCount('shares')) !== 1) fail('Sin red, la constancia salió de la cola')

// ---------- 8. Vuelve la red ----------
await setOffline(false)
await waitFor(`new Promise((resolve) => { const r = indexedDB.open('undreocol-offline'); r.onsuccess = () => { const q = r.result.transaction('shares').objectStore('shares').count(); q.onsuccess = () => resolve(q.result === 0) } })`, 'la constancia se envió sola y salió de la cola', 60000)
const offlineShare = (await routeRow('Casa Sin Red')).lastReceiptShare
if (offlineShare?.channel !== 'whatsapp') fail('La oficina no recibió la constancia hecha sin red', { offlineShare })

const result = {
  ok: consoleErrors.length === 0,
  serverAmount,
  serverLateFee,
  pastDue,
  waUrl: waUrl.slice(0, 60) + '…',
  mailUrl: mailUrl.slice(0, 60) + '…',
  shareOnServer,
  offlineExpected: expected,
  offlineShare,
  consoleErrors,
}
console.log(JSON.stringify(result, null, 2))
ws.close()
proc.kill('SIGKILL')
await new Promise((resolve) => (proc.exitCode !== null ? resolve() : proc.once('exit', resolve)))
process.exit(result.ok ? 0 : 1)
