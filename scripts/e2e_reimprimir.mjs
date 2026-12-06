// Prueba de punta a punta de «reimprimir recibos» (pantalla Imprimir recibos), en navegador real.
//
//  1. Un recibo ya impreso se puede volver a seleccionar e imprimir desde la pantalla, dos veces.
//  2. Cada vez se crea un lote nuevo con su PDF y el recibo sale igual a la primera vez.
//  3. «Anular impresión» funciona (antes fallaba con «Debe enviar el encabezado Idempotency-Key»).
// Montaje: versión compilada (PREVIEW_BASE) y backend en :8000 con base LIMPIA.
// Uso: ADMIN_PASS=... node scripts/e2e_reimprimir.mjs /tmp/capturas   (sale con 1 si algo falla)

import { spawn } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

const outDir = process.argv[2] ?? '/tmp/e2e-reimprimir'
const API = process.env.API_BASE ?? 'http://127.0.0.1:8000/api'
const WEB = process.env.PREVIEW_BASE ?? 'http://127.0.0.1:4173'
const ADMIN_PASS = process.env.ADMIN_PASS ?? ''
const NUEVA = 'Admin-Reimprimir-1'
const BIN = process.env.CHROME_BIN ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`
const PORT = 9349
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let proc = null
const fail = (msg, extra = {}) => { console.log(JSON.stringify({ ok: false, error: msg, ...extra }, null, 2)); proc?.kill('SIGKILL'); process.exit(1) }
async function api(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(`${API}${path}`, { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(method !== 'GET' ? { 'Idempotency-Key': randomUUID() } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) fail(`API ${method} ${path} -> ${res.status}`, { json })
  return json
}
const login = async (u, p) => api('/auth/login', { method: 'POST', body: { login: u, password: p } })

// ---------- Preparación: un lector, un suscriptor, su lectura y el recibo impreso una vez ----------
const l = await login('admin', ADMIN_PASS)
if (l.must_change_password) await api('/auth/change-password', { token: l.token, method: 'POST', body: { current_password: ADMIN_PASS, password: NUEVA, password_confirmation: NUEVA } })
const adminPass = l.must_change_password ? NUEVA : ADMIN_PASS
const admin = (await login('admin', adminPass)).token
const sector = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Sector Rec', type: 'dusun' } })).data.id
const zona = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Zona Rec', code: 'Zona Rec', type: 'rw', parent_id: sector } })).data.id
const manzana = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Manzana Rec', code: 'Manzana Rec', kampung: 'Centro', type: 'rt', parent_id: zona } })).data.id
const creado = await api('/admin/officers', { token: admin, method: 'POST', body: { name: 'Lector Rec', phone: '3008880000', username: 'lector_rec', status: 'aktif', region_ids: [manzana] } })
const f = await login('lector_rec', creado.temporary_password)
await api('/auth/change-password', { token: f.token, method: 'POST', body: { current_password: creado.temporary_password, password: 'Lector-Rec-1', password_confirmation: 'Lector-Rec-1' } })
const lector = (await login('lector_rec', 'Lector-Rec-1')).token
const cliente = await api('/admin/customers', { token: admin, method: 'POST', body: { name: 'Casa Reimpresion', address: 'Calle 3', rt_id: manzana, status: 'aktif', document_number: '73333333' } })
const clienteId = cliente.id ?? cliente.data?.id
const { month, year } = (await api('/admin/settings', { token: admin })).data.settings.billing_period
await api('/petugas/meter-readings', { token: lector, method: 'POST', body: { customer_id: clienteId, previous_meter: 50, current_meter: 61, period_month: month, period_year: year } })
const period = `${year}-${String(month).padStart(2, '0')}`
const recibo = (await api(`/admin/receipts?period=${period}`, { token: admin })).data.find((r) => r.customer_id === clienteId)
if (!recibo) fail('No se creó el recibo de la lectura')
await api('/admin/receipts/batches', { token: admin, method: 'POST', body: { officer_id: recibo.officer_id, period, receipt_ids: [recibo.id] } })
const lotes = async () => (await api(`/admin/receipts?period=${period}`, { token: admin })).data.find((r) => r.id === recibo.id)
const primero = await lotes()

// ---------- Navegador ----------
if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true, () => false)) fail(`El puerto ${PORT} ya está en uso.`)
mkdirSync(outDir, { recursive: true })
rmSync(`${outDir}/perfil-reimprimir`, { recursive: true, force: true })
proc = spawn(BIN, [`--remote-debugging-port=${PORT}`, '--no-sandbox', '--window-size=1366,1000', '--no-proxy-server', `--user-data-dir=${outDir}/perfil-reimprimir`, 'about:blank'], { stdio: 'ignore' })
let ws
for (let i = 0; i < 40 && !ws; i++) { try { const pg = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page'); if (pg) ws = new WebSocket(pg.webSocketDebuggerUrl) } catch { await sleep(250) } }
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0
const pend = new Map()
const consoleErrors = []
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data)
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) }
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
})
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
const ev = async (x) => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value
const shot = async (n) => writeFileSync(`${outDir}/${n}.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
const waitFor = async (x, what, ms = 20000) => { for (let t = 0; t < ms; t += 250) { if (await ev(x)) return; await sleep(250) } await shot('error_timeout'); fail(`Timeout esperando: ${what}`, { pantalla: (await ev('document.body.innerText'))?.slice(0, 900), consoleErrors }) }
const SET = `const setVal = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) };`
const clic = (label) => ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes(${JSON.stringify(label)}) && !x.disabled); if (!b) return false; b.click(); return true })()`)
const fila = `[...document.querySelectorAll('tbody tr')].find((tr) => tr.innerText.includes('Casa Reimpresion'))`

await send('Page.enable'); await send('Runtime.enable')
await send('Page.navigate', { url: `${WEB}/login` })
await waitFor('!!document.querySelector("#login-password")', 'login')
await ev(`(() => { ${SET} setVal(document.querySelector('input[autocomplete=username]'), 'admin'); setVal(document.querySelector('#login-password'), ${JSON.stringify(adminPass)}); document.querySelector('form button[type=submit]').click() })()`)
await waitFor('location.pathname === "/admin/inicio"', 'panel del administrador')
// window.open del PDF: se cambia por una función que cuenta (el navegador sin cabeza no abre pestañas).
const pdfAbiertos = () => ev('window.__pdfs ?? 0')

async function reimprimir(vez) {
  await send('Page.navigate', { url: `${WEB}/admin/recibos` })
  await waitFor(`!!(${fila})`, `fila del recibo impreso (vez ${vez})`)
  await ev(`window.__pdfs = window.__pdfs ?? 0; window.open = () => { window.__pdfs++; return null }`)
  if (!(await ev(`${fila}.innerText.includes('Anular impresión')`))) fail('El recibo debía aparecer como ya impreso')
  if (await ev(`${fila}.querySelector('input[type=checkbox]').disabled`)) fail('La casilla de un recibo impreso sigue bloqueada')
  await ev(`${fila}.querySelector('input[type=checkbox]').click()`)
  await waitFor(`document.body.innerText.includes('1 ya impreso')`, 'aviso de reimpresión en la barra')
  if (vez === 1) await shot('1_seleccion_reimpresion')
  await clic('Preparar 1 recibos')
  await waitFor(`location.pathname === '/admin/recibos/impresion'`, 'vista previa de impresión')
  await ev(`window.__pdfs = 0; window.open = () => { window.__pdfs++; return null }`)
  await waitFor(`[...document.querySelectorAll('button')].some((b) => b.textContent.includes('Imprimir ahora') && !b.disabled)`, 'botón Imprimir ahora')
  await clic('Imprimir ahora')
  await waitFor(`document.body.innerText.includes('recibos impresos. El PDF se abrió')`, `PDF de la reimpresión (vez ${vez})`)
  if ((await pdfAbiertos()) !== 1) fail('No se abrió el PDF')
  if (await ev(`document.body.innerText.includes('no pueden entrar en un lote')`)) fail('El servidor rechazó la reimpresión')
}
await reimprimir(1)
await reimprimir(2)
const despues = await lotes()
if (despues.status !== 'printed' || despues.printed_at !== primero.printed_at) fail('La reimpresión cambió el recibo', { primero, despues })
await shot('2_reimpreso')

// «Anular impresión» desde la pantalla (antes: «Debe enviar el encabezado Idempotency-Key»).
await send('Page.navigate', { url: `${WEB}/admin/recibos` })
await waitFor(`!!(${fila})`, 'fila para anular')
await ev(`[...${fila}.querySelectorAll('button')].find((b) => b.textContent.includes('Anular impresión')).click()`)
await waitFor(`document.body.innerText.includes('Recibo anulado; vuelve a estado sin imprimir')`, 'anulación correcta')
if (await ev(`document.body.innerText.includes('Idempotency-Key')`)) fail('Sigue saliendo el error del encabezado Idempotency-Key')
if ((await lotes()).status !== 'queued') fail('El recibo anulado no quedó sin imprimir')

const result = { ok: consoleErrors.length === 0, reimpresiones: 2, anulado: true, consoleErrors }
console.log(JSON.stringify(result, null, 2))
ws.close(); proc.kill('SIGKILL')
process.exit(result.ok ? 0 : 1)
