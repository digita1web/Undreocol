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
// Foto + OCR (punto 4): sin foto no se puede guardar; la foto de muestra
// (scripts/fixtures, Rain Meter LXSG-13D1) se lee SIN RED: "Casa Uno" tiene
// lectura anterior 0 y se acepta la sugerencia 0 m³ (rodillo dudoso marcado);
// "Casa Dos" es primera lectura: el rodillo a medio girar queda dudoso o sin
// sugerencia, y el lector escribe el número a mano. Las
// fotos suben después de sincronizar y el administrador las puede abrir.
//
// HTTPS en la red local (punto 5, HARNESS T16): con PREVIEW_BASE/API_BASE en https://IP:puerto
// y CA_CERT=<root.crt,intermediate.crt de Caddy>, la prueba confía SOLO en esa CA (como el celular tras instalar
// el certificado) y exige que la página sea un contexto seguro en una IP que NO es localhost:
// ahí es donde el service worker solo existe si el HTTPS es de verdad.
//   NODE_EXTRA_CA_CERTS=<root.crt>  (para las llamadas fetch de Node a la API)
//
// Uso: ADMIN_PASS=... node scripts/e2e_sin_conexion.mjs /tmp/capturas
import { spawn } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createHash, X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'

const outDir = process.argv[2] ?? '/tmp/e2e-offline'
const API = process.env.API_BASE ?? 'http://127.0.0.1:8000/api'
const WEB = process.env.PREVIEW_BASE ?? 'http://127.0.0.1:4173'
const ADMIN_PASS = process.env.ADMIN_PASS ?? ''
const ADMIN_NEW_PASS = process.env.ADMIN_NEW_PASS ?? 'Admin-Offline-1'
const READER_PASS = 'Lector-Offline-1'
const BIN = process.env.CHROME_BIN ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`
const PHOTO = process.env.METER_PHOTO ?? fileURLToPath(new URL('./fixtures/medidor_rain_lxsg13d1.jpg', import.meta.url))
// Black drums of the sample photo (640×640): left 225, top 338, 93×25 px.
const DRUMS_BOX = { x: 225 / 640, y: 338 / 640, width: 93 / 640, height: 25 / 640 }
const CA_CERT = process.env.CA_CERT ?? ''
// Chrome no lee el almacén de certificados de Linux en modo headless: se le indica la CA
// por su huella SPKI (acepta solo cadenas que pasen por esa CA, igual que un certificado instalado).
// Se pasan la raíz y la intermedia (CA_CERT=root.crt,intermediate.crt): el servidor envía la
// intermedia y Chrome busca la huella entre los certificados de la cadena que recibe.
const caSpki = CA_CERT
  ? CA_CERT.split(',').map((f) => createHash('sha256').update(new X509Certificate(readFileSync(f.trim())).publicKey.export({ type: 'spki', format: 'der' })).digest('base64')).join(',')
  : ''
// La red local nunca va por el proxy de salida; internet (p. ej. Google Fonts) sí, si el equipo lo usa.
const upstreamProxy = process.env.https_proxy ?? process.env.HTTPS_PROXY ?? ''
const proxyArgs = upstreamProxy
  ? [`--proxy-server=${upstreamProxy}`, `--proxy-bypass-list=${new URL(WEB).hostname};localhost;127.0.0.1`]
  : ['--no-proxy-server']
let secureInfo = null
const timeline = []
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
  const c = await api('/admin/customers', { token: admin, method: 'POST', body: { name, address: `Calle ${name}`, rt_id: manzana, status: 'aktif', document_number: String(10000000 + (Date.now() % 80000000) + (globalThis.__cc = (globalThis.__cc ?? 0) + 1)) } })
  customers.push({ id: c.id ?? c.data?.id, code: c.customer_code ?? c.data?.customer_code, name })
}
const { month, year } = (await api('/admin/settings', { token: admin })).data.settings.billing_period
// Casa Uno already has last month's reading (0 m³): the OCR can complete doubtful drums from it.
const PERIOD = `${year}-${String(month).padStart(2, '0')}`
const prevMonth = month === 1 ? 12 : month - 1
const prevYear = month === 1 ? year - 1 : year
await api('/petugas/meter-readings', { token: (await login('lector_off', READER_PASS)).token, method: 'POST', body: { customer_id: customers[0].id, previous_meter: 0, current_meter: 0, period_month: prevMonth, period_year: prevYear }, expect: 201 })

// ---------- Navegador ----------
// A browser left over from another run would bring ITS phone storage (old queue): refuse.
if (await fetch('http://127.0.0.1:9335/json/version').then(() => true, () => false)) fail('El puerto 9335 ya está en uso (¿Chromium de una prueba anterior?). Ciérrelo y repita.')
rmSync(`${outDir}/profile`, { recursive: true, force: true })
proc = spawn(BIN, ['--remote-debugging-port=9335', '--no-sandbox', '--window-size=1280,1000', ...proxyArgs, ...(caSpki ? [`--ignore-certificate-errors-spki-list=${caSpki}`] : []), `--user-data-dir=${outDir}/profile`, 'about:blank'], { stdio: 'ignore' })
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
const waitFor = async (expr, what, ms = 15000) => { for (let t = 0; t < ms; t += 250) { if (await ev(expr)) return; await sleep(250) } await shot('error_timeout'); fail(`Timeout esperando: ${what}`, { screen: (await text())?.slice(0, 600), consoleErrors, timeline, debug: process.env.E2E_DEBUG ? await ev(`new Promise((resolve) => { const r = indexedDB.open('undreocol-offline'); r.onsuccess = () => { const tx = r.result.transaction(['queue', 'cache', 'photos']); const out = {}; tx.objectStore('queue').getAll().onsuccess = (e) => { out.queue = e.target.result.map((i) => ({ c: i.customerName, v: i.currentMeter, prev: i.previousMeter, at: i.createdAt, ocr: i.ocrValue })) }; tx.objectStore('photos').getAll().onsuccess = (e) => { out.photos = e.target.result.map((p) => ({ u: p.clientUuid, at: p.createdAt, size: p.blob.size })) }; tx.oncomplete = () => resolve(out) } })`) : undefined }) }
const shot = async (name) => writeFileSync(`${outDir}/${name}.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
const SET = `const setVal = (el, v) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) };`
const setOffline = (offline) => send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('DOM.enable')

async function attachPhoto() {
  const { root } = (await send('DOM.getDocument', { depth: 0 })).result
  const { nodeId } = (await send('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-testid=meter-photo-input]' })).result
  if (!nodeId) fail('No aparece el botón de la foto del medidor')
  await send('DOM.setFileInputFiles', { nodeId, files: [PHOTO] })
  await waitFor('!!document.querySelector("[data-testid=meter-crop-box]")', 'vista previa de la foto con el recuadro')
  // «Girar» (fotos tomadas de lado o al revés): un giro muestra la foto girada y cuatro
  // giros la devuelven tal cual (la que se lee y se recorta). «Enderezar» existe.
  const src = 'document.querySelector("[data-testid=meter-crop-box]").parentElement.querySelector("img").src'
  if (!(await ev('!!document.querySelector("[data-testid=meter-tilt]")'))) fail('Falta la barra «Enderezar»')
  await ev('document.querySelector("[data-testid=meter-rotate]").click()')
  await waitFor(`${src}.startsWith('data:image/jpeg')`, 'la foto girada un cuarto de vuelta')
  for (let i = 0; i < 3; i++) { await ev('document.querySelector("[data-testid=meter-rotate]").click()'); await sleep(50) }
  await waitFor(`${src}.startsWith('blob:')`, 'la foto vuelve a su posición tras cuatro giros')
}
const mouse = (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
async function drag(from, to) {
  // Pauses let the browser deliver each (coalesced) pointermove before the release.
  await mouse('mousePressed', from.x, from.y)
  await sleep(50)
  for (let i = 1; i <= 5; i++) { await mouse('mouseMoved', from.x + (to.x - from.x) * i / 5, from.y + (to.y - from.y) * i / 5); await sleep(50) }
  await sleep(100)
  await mouse('mouseReleased', to.x, to.y)
  await sleep(100)
}
/** Moves/resizes the crop box with real pointer drags until it frames DRUMS_BOX. */
async function frameDrums() {
  await ev('document.querySelector("[data-testid=meter-crop-box]").scrollIntoView({ block: "center" })')
  await sleep(200)
  const rects = async () => await ev(`(() => { const f = document.querySelector('[data-testid=meter-crop-box]').parentElement.getBoundingClientRect(); const b = document.querySelector('[data-testid=meter-crop-box]').getBoundingClientRect(); return { f: { x: f.x, y: f.y, w: f.width, h: f.height }, b: { x: b.x, y: b.y, w: b.width, h: b.height } } })()`)
  let { f, b } = await rects()
  // Move: grab the box near its top-left (away from the resize corner).
  await drag({ x: b.x + 10, y: b.y + 5 }, { x: f.x + DRUMS_BOX.x * f.w + 10, y: f.y + DRUMS_BOX.y * f.h + 5 })
  ;({ f, b } = await rects())
  // Resize: drag the round handle centred on the bottom-right corner to the drums' corner.
  await drag({ x: b.x + b.w, y: b.y + b.h }, { x: f.x + (DRUMS_BOX.x + DRUMS_BOX.width) * f.w, y: f.y + (DRUMS_BOX.y + DRUMS_BOX.height) * f.h })
  ;({ f, b } = await rects())
  const got = { x: (b.x - f.x) / f.w, y: (b.y - f.y) / f.h, width: b.w / f.w, height: b.h / f.h }
  if (Object.keys(got).some((k) => Math.abs(got[k] - DRUMS_BOX[k]) > 0.01)) fail('El recuadro no quedó sobre los rodillos', { got, want: DRUMS_BOX })
}
async function readPhoto() {
  await ev(`[...document.querySelectorAll('button')].find((x) => x.textContent.includes('Leer número de la foto')).click()`)
  await waitFor('!!document.querySelector("[data-testid=meter-ocr-result]") || !!document.querySelector(".meter-photo-capture .error-panel")', 'resultado del OCR', 60000)
  return await ev('(document.querySelector("[data-testid=meter-ocr-result]") || document.querySelector(".meter-photo-capture .error-panel")).innerText')
}

// ---------- 2. Ingreso con señal ----------
await send('Page.navigate', { url: `${WEB}/login` })
await waitFor('!!document.querySelector("#login-password")', 'formulario de login')
await ev(`(() => { ${SET} setVal(document.querySelector('input[autocomplete=username]'), 'lector_off'); setVal(document.querySelector('#login-password'), ${JSON.stringify(READER_PASS)}); document.querySelector('form button[type=submit]').click() })()`)
await waitFor('location.pathname === "/lector/inicio"', 'inicio del lector')
await waitFor('navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)', 'service worker activo')
await send('Page.navigate', { url: `${WEB}/lector/lectura` })
await waitFor(`document.body.innerText.includes('Casa Uno')`, 'ruta descargada (suscriptores en la lectura)')
await waitFor('!!navigator.serviceWorker.controller', 'página controlada por el service worker', 20000)
if (WEB.startsWith('https://')) {
  const seguro = await ev(`({ secure: window.isSecureContext, protocol: location.protocol, host: location.hostname })`)
  if (!seguro.secure || seguro.protocol !== 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(seguro.host)) fail('La prueba HTTPS debe correr en una IP de la red (no localhost) y en contexto seguro', { seguro })
  secureInfo = seguro
  timeline.push(`contexto seguro HTTPS en ${seguro.host}`)
}
// The OCR engine must be downloaded while there is signal (cached by the service worker).
await waitFor(`caches.open('undreocol-ocr-v1').then((c) => c.keys()).then((k) => k.some((r) => r.url.includes('traineddata')) && k.some((r) => r.url.endsWith('.wasm')))`, 'motor OCR guardado en el celular', 90000)

// ---------- 3. Sin red + recarga ----------
await setOffline(true)
await send('Page.reload', { ignoreCache: false })
await waitFor(`document.body.innerText.includes('Sin conexión')`, 'la app abrió sin red y muestra "Sin conexión"', 20000)
await send('Page.navigate', { url: `${WEB}/lector/lectura` })
await waitFor(`document.body.innerText.includes('Casa Uno')`, 'suscriptores desde el celular, sin red', 20000)
await shot('1_sin_red_lectura')

// ---------- 4. Tres lecturas sin conexión (con foto) ----------
// Casa Uno: value from the OCR suggestion (0 m³). Others typed by the reader.
const readings = [[customers[0], 0], [customers[1], 22], [customers[2], 30]]
const ocrTexts = {}
for (const [customer, value] of readings) {
  timeline.push(`${new Date().toISOString()} ${customer.name} start`)
  await ev(`(() => { ${SET}
    const select = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent.includes(${JSON.stringify(customer.name)})))
    const option = [...select.options].find((o) => o.textContent.includes(${JSON.stringify(customer.name)}))
    setVal(select, option.value) })()`)
  await sleep(300)
  await ev(`(() => { ${SET} setVal(document.querySelector('input[placeholder="Número que marca el medidor"]'), '${value}') })()`)
  await sleep(200)
  // Without the photo the reading cannot be saved.
  // Final state (not the transient "Guardando..." of the previous save, trap T13).
  await waitFor(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Guardar y generar factura')); return !!b && b.disabled && document.body.innerText.includes('Falta la foto del medidor') })()`, `guardar bloqueado sin foto (${customer.name})`, 5000)
  await attachPhoto()
  if (customer === customers[0] || customer === customers[1]) {
    await frameDrums()
    ocrTexts[customer.name] = await readPhoto()
    if (customer === customers[0]) {
      if (!/Sugerencia:\s*0\s*0\s*0\s*0\s*0\s*=\s*0 m³/.test(ocrTexts[customer.name]) || !/dudosos/.test(ocrTexts[customer.name])) fail('El OCR sin red no sugirió 0 m³ con rodillo dudoso', { ocr: ocrTexts[customer.name] })
      await ev(`(() => { ${SET} setVal(document.querySelector('input[placeholder="Número que marca el medidor"]'), '') })()`)
      await ev(`[...document.querySelectorAll('[data-testid=meter-ocr-result] button')].find((x) => x.textContent.includes('Usar 0')).click()`)
      await waitFor(`document.querySelector('input[placeholder="Número que marca el medidor"]').value === '0'`, 'la sugerencia del OCR llenó la lectura')
    } else if (!/No se pudo leer con seguridad|dudosos/.test(ocrTexts[customer.name])) {
      // First reading (no previous): the half-turned drum must never pass as sure.
      fail('Primera lectura: el rodillo a medio girar debe quedar dudoso o sin sugerencia', { ocr: ocrTexts[customer.name] })
    }
    if (customer === customers[0]) await shot('1b_ocr_sin_red')
  }
  const clicked = await ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Guardar y generar factura')); if (!b || b.disabled) return false; b.click(); return true })()`)
  timeline.push(`${new Date().toISOString()} ${customer.name} save clicked=${clicked}`)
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
const byCustomer = Object.fromEntries(customers.map((c) => [c.name, officerDetail.readings.filter((r) => r.customer_code === c.code && r.period === PERIOD)]))
const conflicts = (await api('/admin/meter-reading-conflicts', { token: adminNow })).data
const phoneQueue = await ev(`new Promise((resolve) => { const r = indexedDB.open('undreocol-offline'); r.onsuccess = () => { const q = r.result.transaction('queue').objectStore('queue').getAll(); q.onsuccess = () => resolve(q.result.map((i) => ({ name: i.customerName, status: i.status }))) } })`)
const phonePhotos = () => ev(`new Promise((resolve) => { const r = indexedDB.open('undreocol-offline'); r.onsuccess = () => { const q = r.result.transaction('photos').objectStore('photos').count(); q.onsuccess = () => resolve(q.result) } })`)
await waitFor(`new Promise((resolve) => { const r = indexedDB.open('undreocol-offline'); r.onsuccess = () => { const q = r.result.transaction('photos').objectStore('photos').count(); q.onsuccess = () => resolve(q.result === 0) } })`, 'fotos subidas al servidor', 30000)
const photoOk = async (path) => { const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${adminNow}` } }); return res.ok && (res.headers.get('content-type') ?? '').startsWith('image/') && (await res.arrayBuffer()).byteLength > 10000 }
const createdReadings = Object.values(byCustomer).flat()
const photos = {
  phoneLeft: await phonePhotos(),
  readingsWithPhoto: (await api(`/admin/officers/${created.id}`, { token: adminNow })).data.readings.filter((r) => r.has_photo && r.period === PERIOD).length,
  readingPhotosOpen: (await Promise.all(createdReadings.filter((r) => r.has_photo).map((r) => photoOk(`/admin/meter-readings/${r.id}/photo`)))).every(Boolean),
  conflictPhotoOpen: conflicts.length === 1 && await photoOk(`/admin/meter-reading-conflicts/${conflicts[0].id}/photo`),
  casaUnoOcr: byCustomer['Casa Uno'][0]?.ocr_value,
}

const result = {
  ok: byCustomer['Casa Uno'].length === 1 && byCustomer['Casa Uno'][0].current_meter === 0
    && byCustomer['Casa Dos'].length === 1 && byCustomer['Casa Dos'][0].current_meter === 22
    && byCustomer['Casa Tres'].length === 1 && byCustomer['Casa Tres'][0].current_meter === 28
    && conflicts.length === 1 && conflicts[0].phone.current_meter === 30 && conflicts[0].existing.current_meter === 28
    && phoneQueue.length === 1 && phoneQueue[0].status === 'conflict'
    && photos.phoneLeft === 0 && photos.readingsWithPhoto === 2 && photos.readingPhotosOpen && photos.conflictPhotoOpen && photos.casaUnoOcr === 0
    && consoleErrors.length === 0,
  https: secureInfo,
  ocr: ocrTexts,
  photos,
  readings: Object.fromEntries(Object.entries(byCustomer).map(([k, v]) => [k, v.map((r) => r.current_meter)])),
  conflicts: conflicts.map((c) => ({ customer: c.customer_name, phone: c.phone.current_meter, existing: c.existing?.current_meter })),
  phoneQueue,
  consoleErrors,
}
console.log(JSON.stringify(result, null, 2))
ws.close()
proc.kill('SIGKILL')
await new Promise((resolve) => (proc.exitCode !== null ? resolve() : proc.once('exit', resolve)))
process.exit(result.ok ? 0 : 1)
