// Prueba de punta a punta de la AUTORIZACIÓN DE DATOS (Ley 1581) y el contacto del suscriptor.
//
// Requiere la versión COMPILADA (`npm run build && npx vite preview --port 4173`, con el proxy /api
// hacia el backend en :8000) y el backend sobre una base LIMPIA, igual que e2e_sin_conexion.mjs.
//
// Escenario:
//  1. El lector entra con señal y, SIN RED, abre un suscriptor y pide la autorización.
//  2. Sin firma no se puede guardar; un celular inválido se rechaza.
//  3. Con celular válido y la firma dibujada con el ratón, queda en el celular (cola con la firma).
//  4. Vuelve la red: se envía sola, la cola queda vacía y el administrador ve el celular.
//  5. Otro suscriptor autoriza «de palabra» con testigo (con señal).
//  6. El administrador retira la autorización: el celular y el correo se borran.
//
// Uso: ADMIN_PASS=... node scripts/e2e_autorizacion.mjs /tmp/capturas   (sale con 1 si algo falla)

import { spawn } from 'node:child_process'
import { rmSync, mkdirSync, writeFileSync } from 'node:fs'

const outDir = process.argv[2] ?? '/tmp/e2e-autorizacion'
const API = process.env.API_BASE ?? 'http://127.0.0.1:8000/api'
const WEB = process.env.PREVIEW_BASE ?? 'http://127.0.0.1:4173'
const ADMIN_PASS = process.env.ADMIN_PASS ?? ''
const ADMIN_NEW_PASS = process.env.ADMIN_NEW_PASS ?? 'Admin-Autoriza-1'
const READER_PASS = 'Lector-Autoriza-1'
const BIN = process.env.CHROME_BIN ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`
const PORT = 9336
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let proc = null
const timeline = []
const fail = (msg, extra = {}) => { console.log(JSON.stringify({ ok: false, error: msg, timeline, ...extra }, null, 2)); proc?.kill('SIGKILL'); process.exit(1) }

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

// ---------- 1. Preparación por la API ----------
const adminLogin = await login('admin', ADMIN_PASS)
if (adminLogin.must_change_password) {
  await api('/auth/change-password', { token: adminLogin.token, method: 'POST', body: { current_password: ADMIN_PASS, password: ADMIN_NEW_PASS, password_confirmation: ADMIN_NEW_PASS } })
}
const adminPass = adminLogin.must_change_password ? ADMIN_NEW_PASS : ADMIN_PASS
const admin = (await login('admin', adminPass)).token
const sector = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Sector Aut', type: 'dusun' } })).data.id
const zona = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Zona Aut', code: 'Zona Aut', type: 'rw', parent_id: sector } })).data.id
const manzana = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Manzana Aut', code: 'Manzana Aut', kampung: 'Barrio Aut', type: 'rt', parent_id: zona } })).data.id
const created = await api('/admin/officers', { token: admin, method: 'POST', body: { name: 'Lector Autoriza', phone: '3001110000', username: 'lector_aut', status: 'aktif', region_ids: [manzana] } })
const first = await login('lector_aut', created.temporary_password)
await api('/auth/change-password', { token: first.token, method: 'POST', body: { current_password: created.temporary_password, password: READER_PASS, password_confirmation: READER_PASS } })
const customers = []
for (const name of ['Casa Uno', 'Casa Dos']) {
  const c = await api('/admin/customers', { token: admin, method: 'POST', body: { name, address: `Calle ${name}`, rt_id: manzana, status: 'aktif', document_number: String(10000000 + (Date.now() % 80000000) + (globalThis.__cc = (globalThis.__cc ?? 0) + 1)) } })
  customers.push({ name, code: c.customer_code ?? c.data?.customer_code })
}
const contactOf = async (code) => {
  const page = await api(`/admin/customers?search=${encodeURIComponent(code)}`, { token: admin })
  const row = (page.data ?? []).find((c) => c.customer_code === code)
  return { phone: row?.contact_phone ?? null, email: row?.contact_email ?? null, at: row?.contact_consent_at ?? null }
}

// ---------- Navegador ----------
if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true, () => false)) fail(`El puerto ${PORT} ya está en uso (¿Chromium de una prueba anterior?). Ciérrelo y repita.`)
mkdirSync(outDir, { recursive: true })
rmSync(`${outDir}/profile`, { recursive: true, force: true })
proc = spawn(BIN, [`--remote-debugging-port=${PORT}`, '--no-sandbox', '--window-size=420,900', '--no-proxy-server', `--user-data-dir=${outDir}/profile`, 'about:blank'], { stdio: 'ignore' })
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
    // Sin red es esperado: fallan las llamadas, y el servidor responde 422 a lo inválido a propósito.
    if (!/Failed to fetch|ERR_INTERNET_DISCONNECTED|NetworkError|net::|status of 4\d\d/i.test(line)) consoleErrors.push(line)
  }
})
const send = (method, params = {}) => new Promise((r) => { const mid = ++id; pending.set(mid, r); ws.send(JSON.stringify({ id: mid, method, params })) })
const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value
const text = () => ev('document.body.innerText')
const shot = async (name) => writeFileSync(`${outDir}/${name}.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
const waitFor = async (expr, what, ms = 15000) => {
  for (let t = 0; t < ms; t += 250) { if (await ev(expr)) return; await sleep(250) }
  await shot('error_timeout')
  fail(`Timeout esperando: ${what}`, { screen: (await text())?.slice(0, 700), consoleErrors })
}
const SET = `const setVal = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) };`
const setOffline = (offline) => send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
const clickButton = (label) => ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes(${JSON.stringify(label)})); if (!b || b.disabled) return false; b.click(); return true })()`)
const consentsInPhone = () => ev(`new Promise((resolve) => { const r = indexedDB.open('undreocol-offline'); r.onsuccess = () => { const q = r.result.transaction('consents').objectStore('consents').getAll(); q.onsuccess = () => resolve(q.result.map((i) => ({ name: i.customerName, method: i.method, phone: i.phone, signature: i.signature ? i.signature.size : 0, version: i.textVersion, message: i.message ?? null }))) } })`)
const mouse = (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
async function sign() {
  const r = await ev(`(() => { const c = document.querySelector('.signature-pad canvas'); c.scrollIntoView({ block: 'center' }); const b = c.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height } })()`)
  if (!r) fail('No aparece el recuadro de la firma')
  await sleep(200)
  const r2 = await ev(`(() => { const b = document.querySelector('.signature-pad canvas').getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height } })()`)
  await mouse('mousePressed', r2.x + r2.w * 0.15, r2.y + r2.h * 0.6)
  await sleep(40)
  for (let i = 1; i <= 24; i++) {
    await mouse('mouseMoved', r2.x + r2.w * (0.15 + 0.7 * i / 24), r2.y + r2.h * (0.6 - 0.35 * Math.sin(i / 4)))
    await sleep(15)
  }
  await mouse('mouseReleased', r2.x + r2.w * 0.85, r2.y + r2.h * 0.5)
  await sleep(100)
}
async function openDetail(name) {
  await send('Page.navigate', { url: `${WEB}/lector/suscriptores` })
  await waitFor(`document.body.innerText.includes(${JSON.stringify(name)})`, `lista con ${name}`)
  await ev(`(() => { const row = [...document.querySelectorAll('tr')].find((r) => r.innerText.includes(${JSON.stringify(name)})); row.querySelector('button').click() })()`)
  await waitFor(`document.body.innerText.includes('Contacto del suscriptor')`, `detalle de ${name}`)
}

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('DOM.enable')

// ---------- 2. Ingreso con señal ----------
await send('Page.navigate', { url: `${WEB}/login` })
await waitFor('!!document.querySelector("#login-password")', 'formulario de login')
await ev(`(() => { ${SET} setVal(document.querySelector('input[autocomplete=username]'), 'lector_aut'); setVal(document.querySelector('#login-password'), ${JSON.stringify(READER_PASS)}); document.querySelector('form button[type=submit]').click() })()`)
await waitFor('location.pathname === "/lector/inicio"', 'inicio del lector')
await waitFor('navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)', 'service worker activo')
await send('Page.navigate', { url: `${WEB}/lector/suscriptores` })
await waitFor(`document.body.innerText.includes('Casa Uno')`, 'ruta descargada')
await sleep(1500) // deja que termine la primera sincronización y se guarde la ruta

// ---------- 3. SIN RED: pedir autorización ----------
await setOffline(true)
await ev(`(() => { const row = [...document.querySelectorAll('tr')].find((r) => r.innerText.includes('Casa Uno')); row.querySelector('button').click() })()`)
await waitFor(`document.body.innerText.includes('Contacto del suscriptor')`, 'detalle de Casa Uno')
if (!/Sin autorización/.test(await text())) fail('El suscriptor nuevo debe mostrar «Sin autorización»')
await clickButton('Pedir autorización')
await waitFor(`!!document.querySelector('.consent-modal')`, 'ventana de autorización')
const consentShown = await ev(`document.querySelector('.consent-text').innerText`)
if (!/Casa Uno/.test(consentShown) || !/no se venden ni se comparten/.test(consentShown)) fail('El texto de autorización no muestra el nombre ni la promesa de privacidad', { consentShown })
await shot('1_autorizacion_vacia')

// Sin firma el botón queda bloqueado.
await ev(`(() => { ${SET} setVal(document.querySelector('input[type=tel]'), '123') })()`)
await ev(`document.querySelector('.consent-modal input[type=checkbox]').click()`)
const blockedWithoutInk = await ev(`[...document.querySelectorAll('.consent-modal button')].find((x) => x.textContent.includes('Autorizo')).disabled`)
if (!blockedWithoutInk) fail('Sin firma, el botón «Autorizo y guardar» debe estar bloqueado')
await sign()
await shot('2_firma_dibujada')
// Celular inválido: se rechaza con mensaje claro y no se guarda nada.
if (!(await clickButton('Autorizo'))) fail('Con firma, el botón debe estar activo')
await waitFor(`document.body.innerText.includes('El celular debe tener 10 dígitos')`, 'mensaje de celular inválido')
if ((await consentsInPhone()).length !== 0) fail('Un celular inválido no debe guardar nada en el celular')

// Celular válido: queda en el celular, con su firma.
await ev(`(() => { ${SET} setVal(document.querySelector('input[type=tel]'), '+57 300 123 4567') })()`)
if (!(await clickButton('Autorizo'))) fail('No se pudo guardar la autorización')
await waitFor(`!document.querySelector('.consent-modal') && document.body.innerText.includes('Autorizó')`, 'detalle con la autorización guardada sin red')
await waitFor(`document.body.innerText.includes('3001234567')`, 'celular normalizado visible')
const queued = await consentsInPhone()
if (queued.length !== 1 || queued[0].method !== 'signature' || queued[0].phone !== '3001234567' || queued[0].signature < 300 || queued[0].version !== 'v1') fail('La cola del celular no tiene la autorización con su firma', { queued })
await shot('3_guardada_sin_red')

// ---------- 4. Vuelve la red ----------
await setOffline(false)
await waitFor(`new Promise((resolve) => { const r = indexedDB.open('undreocol-offline'); r.onsuccess = () => { const q = r.result.transaction('consents').objectStore('consents').count(); q.onsuccess = () => resolve(q.result === 0) } })`, 'la autorización se envió sola y salió de la cola', 40000)
const afterSync = await contactOf(customers[0].code)
if (afterSync.phone !== '3001234567' || !afterSync.at) fail('El administrador no ve el celular autorizado', { afterSync })

// ---------- 5. De palabra, con testigo (con señal) ----------
await openDetail('Casa Dos')
await clickButton('Pedir autorización')
await waitFor(`!!document.querySelector('.consent-modal')`, 'ventana de autorización (Casa Dos)')
await ev(`[...document.querySelectorAll('.consent-modal input[type=radio]')][1].click()`)
await waitFor(`!document.querySelector('.signature-pad')`, 'cambia a «de palabra» sin firma')
await ev(`(() => { ${SET} setVal(document.querySelector('input[type=tel]'), '3109998888'); setVal(document.querySelector('input[type=email]'), 'Casa.Dos@Correo.com') })()`)
await ev(`document.querySelector('.consent-modal input[type=checkbox]').click()`)
await clickButton('Autorizo')
await waitFor(`document.body.innerText.includes('Escriba el nombre del testigo')`, 'pide el nombre del testigo')
await ev(`(() => { ${SET} const w = [...document.querySelectorAll('.consent-modal input')].find((i) => i.placeholder === 'Nombre completo'); setVal(w, 'Carlos Pérez') })()`)
await clickButton('Autorizo')
await waitFor(`!document.querySelector('.consent-modal') && document.body.innerText.includes('casa.dos@correo.com')`, 'autorización de palabra guardada')
await waitFor(`document.body.innerText.includes('Autorización guardada.')`, 'confirmada por la oficina (con señal)')
const dos = await contactOf(customers[1].code)
if (dos.phone !== '3109998888' || dos.email !== 'casa.dos@correo.com') fail('Casa Dos no quedó con su celular y correo', { dos })
await shot('4_de_palabra')

// ---------- 6. El administrador retira la autorización ----------
await api(`/admin/customers/${customers[0].code}/consent`, { token: admin, method: 'DELETE' })
const revoked = await contactOf(customers[0].code)
if (revoked.phone !== null || revoked.at !== null) fail('Retirar la autorización no borró el celular', { revoked })

const result = {
  ok: consoleErrors.length === 0,
  blockedWithoutInk,
  queuedOffline: queued,
  afterSync,
  casaDos: dos,
  revoked,
  consoleErrors,
}
console.log(JSON.stringify(result, null, 2))
ws.close()
proc.kill('SIGKILL')
await new Promise((resolve) => (proc.exitCode !== null ? resolve() : proc.once('exit', resolve)))
process.exit(result.ok ? 0 : 1)
