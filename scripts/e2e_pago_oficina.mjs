// Prueba de punta a punta del pago en oficina, en navegador real (Node 22 + Chromium).
//
// 1) EN LA INTERFAZ, el administrador entra con la contraseña temporal de una
//    instalación limpia y la cambia en la pantalla obligatoria.
// 2) Prepara por la API: sector/zona/manzana, un lector, un suscriptor, la
// lectura del lector y la impresión del recibo. Luego, EN LA INTERFAZ, el
// administrador busca al suscriptor en /admin/pagos, abre "Registrar pago",
// elige Nequi, escribe el comprobante y guarda. Verifica por la API que la
// factura quedó pagada y que el ingreso llegó a la caja Nequi.
//
// Requiere backend en :8000 y vite en :5173 sobre una base LIMPIA (ver HARNESS.md).
// Uso: CHROME_BIN=... ADMIN_PASS=... node scripts/e2e_pago_oficina.mjs /tmp/capturas
import { spawn } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'

const outDir = process.argv[2] ?? '/tmp/e2e-capturas'
const API = process.env.API_BASE ?? 'http://127.0.0.1:8000/api'
const WEB = process.env.SMOKE_BASE ?? 'http://127.0.0.1:5173'
const ADMIN_PASS = process.env.ADMIN_PASS ?? ''
// New password chosen on the forced change screen (clean install).
const ADMIN_NEW_PASS = process.env.ADMIN_NEW_PASS ?? 'Admin-E2E-2026'
const BIN = process.env.CHROME_BIN ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const fail = (msg, extra = {}) => { console.log(JSON.stringify({ ok: false, error: msg, ...extra }, null, 2)); process.exit(1) }

// ---------- helpers API ----------
async function api(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'Idempotency-Key': `e2e-${Date.now()}-${Math.random()}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) fail(`API ${method} ${path} -> ${res.status}`, { json })
  return json
}
const login = async (user, pass) => (await api('/auth/login', { method: 'POST', body: { login: user, password: pass } })).token

// ---------- UI: login + cambio obligatorio ----------
rmSync(`${outDir}/profile`, { recursive: true, force: true })
const proc = spawn(BIN, ['--remote-debugging-port=9334', '--no-sandbox', '--window-size=1366,1000', `--user-data-dir=${outDir}/profile`, 'about:blank'], { stdio: 'ignore' })
let ws
for (let i = 0; i < 40 && !ws; i++) {
  try { const page = (await (await fetch('http://127.0.0.1:9334/json')).json()).find((t) => t.type === 'page'); if (page) ws = new WebSocket(page.webSocketDebuggerUrl) } catch { await sleep(250) }
}
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0
const pending = new Map()
const consoleErrors = []
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data)
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id) }
  if (msg.method === 'Runtime.exceptionThrown') consoleErrors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
})
const send = (method, params = {}) => new Promise((r) => { const mid = ++id; pending.set(mid, r); ws.send(JSON.stringify({ id: mid, method, params })) })
const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value
const waitFor = async (expr, what, ms = 10000) => { for (let t = 0; t < ms; t += 250) { if (await ev(expr)) return; await sleep(250) } fail(`Timeout esperando: ${what}`, { screen: (await ev('document.body.innerText'))?.slice(0, 500) }) }
const shot = async (name) => writeFileSync(`${outDir}/${name}.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
const SET = `const set = (el, v) => { const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) };`
const clickText = (selector, text) => ev(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.trim() === ${JSON.stringify(text)} && !e.disabled); if (!el) return false; el.click(); return true })()`)

await send('Page.enable'); await send('Runtime.enable')
await send('Page.navigate', { url: `${WEB}/login` })
await waitFor('!!document.querySelector("#login-password")', 'formulario de login')
await ev(`(() => { ${SET} set(document.querySelector('input[autocomplete=username]'), 'admin'); set(document.querySelector('#login-password'), ${JSON.stringify(ADMIN_PASS)}); document.querySelector('form button[type=submit]').click() })()`)
// Clean install: the admin's password is temporary -> forced change screen.
await waitFor('document.body.innerText.includes("Cambie su contraseña") || location.pathname === "/admin/inicio"', 'pantalla de cambio obligatorio o panel')
const forcedChangeShown = await ev('document.body.innerText.includes("Cambie su contraseña")')
if (forcedChangeShown) {
  await shot('0_cambio_obligatorio')
  await ev(`(() => { ${SET} const [cur, nue, rep] = document.querySelectorAll('input[type=password]'); set(cur, ${JSON.stringify(ADMIN_PASS)}); set(nue, ${JSON.stringify(ADMIN_NEW_PASS)}); set(rep, ${JSON.stringify(ADMIN_NEW_PASS)}); document.querySelector('form button[type=submit]').click() })()`)
}
await waitFor('location.pathname === "/admin/inicio" && !document.body.innerText.includes("Cambie su contraseña")', 'entrar al panel tras cambiar la contraseña', 20000)
const adminPassword = forcedChangeShown ? ADMIN_NEW_PASS : ADMIN_PASS



// ---------- API setup ----------
const admin = await login('admin', adminPassword)
const sector = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Sector E2E', type: 'dusun' } })).data.id
const zona = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Zona E2E', code: 'Zona E2E', type: 'rw', parent_id: sector } })).data.id
const manzana = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Manzana E2E', code: 'Manzana E2E', kampung: 'Barrio E2E', type: 'rt', parent_id: zona } })).data.id
const created = await api('/admin/officers', { token: admin, method: 'POST', body: { name: 'Lector E2E', phone: '3009998877', username: 'lector_e2e', status: 'aktif', region_ids: [manzana] } })
if (!created.temporary_password) fail('El lector nuevo no recibió contraseña temporal')
const customer = (await api('/admin/customers', { token: admin, method: 'POST', body: { name: 'Suscriptora E2E', address: 'Calle 9 # 9-9', rt_id: manzana, status: 'aktif', document_number: String(10000000 + (Date.now() % 80000000) + (globalThis.__cc = (globalThis.__cc ?? 0) + 1)) } }))
const customerId = customer.id ?? customer.data?.id
const customerCode = customer.customer_code ?? customer.data?.customer_code
// The phone is no longer the password; the temporary one must be changed first.
const phoneLogin = await fetch(`${API}/auth/login`, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ login: 'lector_e2e', password: '3009998877' }) })
if (phoneLogin.status !== 422) fail('El celular todavía sirve como contraseña del lector')
const officer = await login('lector_e2e', created.temporary_password)
await api('/auth/change-password', { token: officer, method: 'POST', body: { current_password: created.temporary_password, password: 'Lector-E2E-1', password_confirmation: 'Lector-E2E-1' } })
const settings = (await api('/admin/settings', { token: admin })).data.settings
const { month, year } = settings.billing_period
await api('/petugas/meter-readings', { token: officer, method: 'POST', body: { customer_id: customerId, previous_meter: 100, current_meter: 112, period_month: month, period_year: year } })
const period = `${year}-${String(month).padStart(2, '0')}`
const receipts = (await api(`/admin/receipts?period=${period}`, { token: admin })).data
const receipt = receipts.find((r) => r.customer_id === customerId || r.customer_code === customerCode) ?? receipts[0]
await api('/admin/receipts/batches', { token: admin, method: 'POST', body: { officer_id: receipt.officer_id, period, receipt_ids: [receipt.id] } })
const before = (await api('/admin/cash-accounts', { token: admin })).data.find((a) => a.type === 'nequi')

await send('Page.navigate', { url: `${WEB}/admin/pagos` })
await waitFor(`document.body.innerText.includes(${JSON.stringify(customerCode)})`, 'factura pendiente en la lista')
await ev(`(() => { ${SET} set(document.querySelector('.search-field input'), ${JSON.stringify(customerCode)}) })()`)
await clickText('button', 'Buscar')
await sleep(800)
await shot('1_pendientes')
if (!(await clickText('table button', 'Registrar pago'))) fail('No se encontró el botón Registrar pago habilitado')
await waitFor('!!document.querySelector("form.payment-modal")', 'modal de pago')
await clickText('form.payment-modal .method-card', 'Nequi')
// Submitting without reference must be blocked by the form.
await ev(`document.querySelector('form.payment-modal button[type=submit]').click()`)
await sleep(400)
const blockedWithoutRef = await ev(`!!document.querySelector('form.payment-modal')`)
await ev(`(() => { ${SET} set(document.querySelector('form.payment-modal input[maxlength="60"]'), 'NQ-E2E-001') })()`)
await shot('2_modal')
await ev(`document.querySelector('form.payment-modal button[type=submit]').click()`)
await waitFor('!document.querySelector("form.payment-modal")', 'cierre del modal tras guardar')
await waitFor(`document.body.innerText.includes('NQ-E2E-001')`, 'pago en la tabla de pagos registrados')
await shot('3_registrado')

const payable = (await api(`/admin/payments/payable?search=${encodeURIComponent(customerCode)}`, { token: admin })).data
const payments = (await api(`/admin/payments?period=${new Date().toISOString().slice(0, 7)}`, { token: admin })).data
const after = (await api('/admin/cash-accounts', { token: admin })).data.find((a) => a.type === 'nequi')
const registered = payments.find((p) => p.reference === 'NQ-E2E-001')
const result = {
  ok: forcedChangeShown && Boolean(registered) && payable.length === 0 && blockedWithoutRef && consoleErrors.length === 0
    && after.balance - before.balance === registered?.amount,
  forcedChangeShown,
  blockedWithoutRef,
  billStillPayable: payable.length,
  payment: registered,
  nequiBalance: { before: before.balance, after: after.balance },
  consoleErrors,
}
console.log(JSON.stringify(result, null, 2))
ws.close(); proc.kill()
process.exit(result.ok ? 0 : 1)
