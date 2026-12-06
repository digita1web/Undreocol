// Prueba de punta a punta de «Escanear medidor» (app del lector), en navegador real.
//
// Mismo montaje que e2e_recibo.mjs (versión compilada en :4173, backend en :8000, base LIMPIA).
//  1. Serie que ya existe → abre la lectura de ese suscriptor.
//  2. Serie nueva → «Es de un suscriptor que ya existe» → queda asignada en el servidor.
//  3. Serie nueva → «Registrar suscriptor nuevo» con foto, primera lectura y autorización de palabra.
//  4. Cédula repetida → se rechaza con el nombre del dueño y no queda nada en la cola.
//  5. SIN RED: el registro queda en el celular y se envía solo al volver la red.
//  6. Manzana que NO está en la ruta («MANZANA 21»): el lector la crea con su barrio y queda en la oficina.
//  7. Sin red, otra casa en «mz 21»: el celular ya tiene la Manzana 21 en su ruta, la sugiere
//     (no ofrece crearla otra vez) y al volver la red el registro llega a esa misma manzana.
// Uso: ADMIN_PASS=... node scripts/e2e_escanear.mjs /tmp/capturas   (sale con 1 si algo falla)

import { spawn } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const outDir = process.argv[2] ?? '/tmp/e2e-escanear'
const API = process.env.API_BASE ?? 'http://127.0.0.1:8000/api'
const WEB = process.env.PREVIEW_BASE ?? 'http://127.0.0.1:4173'
const ADMIN_PASS = process.env.ADMIN_PASS ?? ''
const NUEVA = 'Admin-Escanear-1'
const READER = 'lector_scan'
const READER_PASS = 'Lector-Scan-1'
const FOTO = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/medidor_rain_lxsg13d1.jpg')
const BIN = process.env.CHROME_BIN ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`
const PORT = 9343
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let proc = null
const fail = (msg, extra = {}) => { console.log(JSON.stringify({ ok: false, error: msg, ...extra }, null, 2)); proc?.kill('SIGKILL'); process.exit(1) }
async function api(path, { token, method = 'GET', body, expect } = {}) {
  const res = await fetch(`${API}${path}`, { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const json = await res.json().catch(() => ({}))
  if (expect ? res.status !== expect : !res.ok) fail(`API ${method} ${path} -> ${res.status}`, { json })
  return json
}
const login = (u, p) => api('/auth/login', { method: 'POST', body: { login: u, password: p } })

// ---------- Preparación ----------
const l = await login('admin', ADMIN_PASS)
if (l.must_change_password) await api('/auth/change-password', { token: l.token, method: 'POST', body: { current_password: ADMIN_PASS, password: NUEVA, password_confirmation: NUEVA } })
const admin = (await login('admin', l.must_change_password ? NUEVA : ADMIN_PASS)).token
const sector = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Sector Scan', type: 'dusun' } })).data.id
const zona = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Zona Scan', code: 'Zona Scan', type: 'rw', parent_id: sector } })).data.id
const manzana = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Manzana 4', code: 'Manzana 4', kampung: 'El Prado', type: 'rt', parent_id: zona } })).data.id
const creado = await api('/admin/officers', { token: admin, method: 'POST', body: { name: 'Lector Scan', phone: '3006660000', username: READER, status: 'aktif', region_ids: [manzana] } })
const f = await login(READER, creado.temporary_password)
await api('/auth/change-password', { token: f.token, method: 'POST', body: { current_password: creado.temporary_password, password: READER_PASS, password_confirmation: READER_PASS } })
await api('/admin/customers', { token: admin, method: 'POST', expect: 201, body: { name: 'Casa Serie', address: 'Calle 1', rt_id: manzana, status: 'aktif', document_number: '71111111', meter_serial: '26 012680' } })
await api('/admin/customers', { token: admin, method: 'POST', expect: 201, body: { name: 'Casa Sin Medidor', address: 'Calle 2', rt_id: manzana, status: 'aktif', document_number: '72222222' } })
const porCedula = async (cc) => ((await api(`/admin/customers?search=${cc}`, { token: admin })).data ?? []).find((c) => c.document_number === cc)

// ---------- Navegador ----------
if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true, () => false)) fail(`El puerto ${PORT} ya está en uso.`)
mkdirSync(outDir, { recursive: true })
rmSync(`${outDir}/perfil-escanear`, { recursive: true, force: true })
proc = spawn(BIN, [`--remote-debugging-port=${PORT}`, '--no-sandbox', '--window-size=420,900', '--no-proxy-server', `--user-data-dir=${outDir}/perfil-escanear`, 'about:blank'], { stdio: 'ignore' })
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
const texto = () => ev('document.body.innerText')
const shot = async (n) => writeFileSync(`${outDir}/${n}.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
const waitFor = async (x, what, ms = 20000) => { for (let t = 0; t < ms; t += 250) { if (await ev(x)) return; await sleep(250) } await shot('error_timeout'); fail(`Timeout esperando: ${what}`, { pantalla: (await texto())?.slice(0, 900), consoleErrors }) }
const SET = `const setVal = (el, v) => { const p = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(p, 'value').set.call(el, v); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })) };`
const clic = (label) => ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes(${JSON.stringify(label)}) && !x.disabled); if (!b) return false; b.click(); return true })()`)
const setOffline = (offline) => send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
const registrosEnCola = () => ev(`new Promise((r) => { const q = indexedDB.open('undreocol-offline'); q.onsuccess = () => { const c = q.result.transaction('registrations').objectStore('registrations').count(); c.onsuccess = () => r(c.result) } })`)
async function irAEscanear() {
  await send('Page.navigate', { url: `${WEB}/lector/escanear` })
  await waitFor(`!!document.querySelector('[data-testid=scan-serial]')`, 'pantalla Escanear')
}
async function buscarSerie(serie) {
  await waitFor(`!document.querySelector('[data-testid=scan-search]').disabled`, 'ruta cargada (botón Buscar activo)')
  await ev(`(() => { ${SET} setVal(document.querySelector('[data-testid=scan-serial]'), ${JSON.stringify(serie)}) })()`)
  await ev(`document.querySelector('[data-testid=scan-search]').click()`)
}
async function subirFoto() {
  const { root } = (await send('DOM.getDocument', {})).result
  const { nodeId } = (await send('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-testid=serial-photo-input]' })).result
  await send('DOM.setFileInputFiles', { files: [FOTO], nodeId })
  await waitFor(`!!document.querySelector('[data-testid=serial-photo-preview]')`, 'foto cargada')
}
async function llenarRegistro({ nombre, cedula, telefono, lote, lectura, manzanaNueva = null, barrio = '', escribir = '4', sugerida = 'Manzana 4' }) {
  await waitFor(`!!document.querySelector('[data-testid=scan-register]')`, 'formulario de registro')
  await ev(`(() => { ${SET} const f = document.querySelector('[data-testid=scan-register]'); const campo = (t) => [...f.querySelectorAll('label')].find((l) => l.textContent.trim().startsWith(t)).querySelector('input,select');
    setVal(campo('Nombre completo'), ${JSON.stringify(nombre)}); setVal(campo('Cédula'), ${JSON.stringify(cedula)}); setVal(campo('Celular WhatsApp'), ${JSON.stringify(telefono)});
    setVal(campo('Lote'), ${JSON.stringify(lote)}); setVal(campo('Primera lectura'), ${JSON.stringify(lectura)});
    [...f.querySelectorAll('input[type=radio]')][1].click() })()`)
  if (manzanaNueva) {
    // Manzana que no está en la ruta: «+ Crear …» y el barrio.
    await ev(`(() => { ${SET} setVal(document.querySelector('[data-testid=scan-manzana]'), ${JSON.stringify(manzanaNueva)}) })()`)
    await waitFor(`!!document.querySelector('[data-testid=scan-manzana-nueva]')`, 'botón crear manzana')
    await ev(`document.querySelector('[data-testid=scan-manzana-nueva]').click()`)
    await waitFor(`!!document.querySelector('[data-testid=scan-barrio]')`, 'campo barrio')
    await ev(`(() => { ${SET} setVal(document.querySelector('[data-testid=scan-barrio]'), ${JSON.stringify(barrio)}) })()`)
  } else {
    // Manzana escrita: «4» sugiere «Manzana 4 · El Prado».
    await ev(`(() => { ${SET} setVal(document.querySelector('[data-testid=scan-manzana]'), ${JSON.stringify(escribir)}) })()`)
    await waitFor(`[...document.querySelectorAll('.manzana-sugerencias button')].some((b) => b.innerText.includes(${JSON.stringify(sugerida)}))`, 'sugerencia de manzana')
    if (await ev(`!!document.querySelector('[data-testid=scan-manzana-nueva]')`)) fail(`Ofreció crear «${escribir}» aunque ya está en la ruta`)
    await ev(`[...document.querySelectorAll('.manzana-sugerencias button')].find((b) => b.innerText.includes(${JSON.stringify(sugerida)})).click()`)
    await waitFor(`document.querySelector('[data-testid=scan-manzana]').value.includes(${JSON.stringify(sugerida)})`, 'manzana elegida')
  }
  await waitFor(`[...document.querySelectorAll('[data-testid=scan-register] label')].some((l) => l.textContent.trim().startsWith('Nombre del testigo'))`, 'campo testigo')
  await ev(`(() => { ${SET} const f = document.querySelector('[data-testid=scan-register]'); setVal([...f.querySelectorAll('label')].find((l) => l.textContent.trim().startsWith('Nombre del testigo')).querySelector('input'), 'Testigo Prueba'); [...f.querySelectorAll('input[type=checkbox]')].at(-1).click() })()`)
}

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('DOM.enable')
await send('Page.navigate', { url: `${WEB}/login` })
await waitFor('!!document.querySelector("#login-password")', 'login')
await ev(`(() => { ${SET} setVal(document.querySelector('input[autocomplete=username]'), ${JSON.stringify(READER)}); setVal(document.querySelector('#login-password'), ${JSON.stringify(READER_PASS)}); document.querySelector('form button[type=submit]').click() })()`)
await waitFor('location.pathname === "/lector/inicio"', 'inicio del lector')
await sleep(2000)   // ruta y perfil (con las manzanas) guardados en el celular

// 1. Serie que ya existe
await irAEscanear()
await buscarSerie('26 012680')
await waitFor(`!!document.querySelector('[data-testid=scan-found]') && document.body.innerText.includes('Casa Serie')`, 'suscriptor encontrado por la serie')
await shot('1_encontrado')
await clic('Registrar lectura de este suscriptor')
await waitFor(`location.pathname === '/lector/lectura' && document.body.innerText.includes('Casa Serie')`, 'lectura de Casa Serie')

// 1b. Un dígito distinto (dedo o vista): pregunta por la serie parecida antes de registrar otra.
await irAEscanear()
await buscarSerie('26 012681')
await waitFor(`!!document.querySelector('[data-testid=scan-similar]') && document.body.innerText.includes('¿Es el medidor 26 012680 de Casa Serie?')`, 'aviso de serie parecida')
await shot('1b_parecida')

// 2. Serie nueva → suscriptor existente
await irAEscanear()
await buscarSerie('26012684')
await waitFor(`!!document.querySelector('[data-testid=scan-new]')`, 'medidor no registrado')
await clic('Es de un suscriptor que ya existe')
await waitFor(`!!document.querySelector('[data-testid=scan-assign]') && document.body.innerText.includes('Casa Sin Medidor')`, 'lista para asignar')
await ev(`[...document.querySelectorAll('.scan-list li')].find((li) => li.innerText.includes('Casa Sin Medidor')).querySelector('button').click()`)
await waitFor(`location.pathname === '/lector/lectura'`, 'lectura tras asignar')
for (let t = 0; t < 40 && (await porCedula('72222222'))?.meter_serial !== '26012684'; t++) await sleep(250)
if ((await porCedula('72222222'))?.meter_serial !== '26012684') fail('El medidor no quedó asignado en el servidor', { c: await porCedula('72222222') })

// 3. Suscriptor nuevo con foto, primera lectura y autorización
await irAEscanear()
await subirFoto()
await buscarSerie('26 012687')
await waitFor(`!!document.querySelector('[data-testid=scan-new]')`, 'medidor nuevo (3)')
await clic('Registrar suscriptor nuevo')
await llenarRegistro({ cedula: '1.098.765.432', lectura: '6', lote: '7', nombre: 'Rosa Elena Suárez', telefono: '300 555 1234' })
await shot('2_registro')
await clic('Registrar suscriptor')
await waitFor(`location.pathname === '/lector/lectura' && document.body.innerText.includes('Rosa Elena Suárez')`, 'lectura del suscriptor nuevo')
const rosa = await porCedula('1098765432')
if (!rosa || rosa.meter_serial !== '26012687' || rosa.lote !== '7' || rosa.contact_phone !== '3005551234' || rosa.address !== 'Manzana 4, Lote 7, Barrio El Prado') fail('El suscriptor nuevo no quedó bien en el servidor', { rosa })

// 4. Cédula repetida → rechazada con el dueño, nada en la cola
await irAEscanear()
await subirFoto()
await buscarSerie('26012699')
await waitFor(`!!document.querySelector('[data-testid=scan-new]')`, 'medidor nuevo (4)')
await clic('Registrar suscriptor nuevo')
await llenarRegistro({ cedula: '1098765432', lectura: '', lote: '1', nombre: 'Otra Persona', telefono: '3001112233' })
await clic('Registrar suscriptor')
await waitFor(`document.body.innerText.includes('Esa cédula ya es de Rosa Elena Suárez')`, 'rechazo por cédula repetida')
if ((await registrosEnCola()) !== 0) fail('El registro rechazado no debe quedar en la cola')
await shot('3_cedula_repetida')

// 5. SIN RED
await irAEscanear()
await setOffline(true)
await buscarSerie('26012685')
await waitFor(`!!document.querySelector('[data-testid=scan-new]')`, 'medidor nuevo sin red')
await clic('Registrar suscriptor nuevo')
await llenarRegistro({ cedula: '43333333', lectura: '', lote: '9', nombre: 'Casa Sin Red', telefono: '3014445566' })
await clic('Registrar suscriptor')
await waitFor(`document.body.innerText.includes('Suscriptor guardado en el celular')`, 'guardado sin red')
if ((await registrosEnCola()) !== 1) fail('Sin red, el registro debe quedar en la cola del celular')
await setOffline(false)
await waitFor(`new Promise((r) => { const q = indexedDB.open('undreocol-offline'); q.onsuccess = () => { const c = q.result.transaction('registrations').objectStore('registrations').count(); c.onsuccess = () => r(c.result === 0) } })`, 'el registro sin red se envía solo', 90000)
if ((await porCedula('43333333'))?.meter_serial !== '26012685') fail('El registro hecho sin red no llegó a la oficina')

// 6. Manzana nueva escrita por el lector (no está en su ruta)
await irAEscanear()
await buscarSerie('26012674')
await waitFor(`!!document.querySelector('[data-testid=scan-new]')`, 'medidor nuevo (6)')
await clic('Registrar suscriptor nuevo')
await llenarRegistro({ barrio: 'Villa Nueva', cedula: '80001648', lectura: '', lote: 'Casa 24', manzanaNueva: 'MANZANA 21', nombre: 'Nelson Abel Perez', telefono: '3124797138' })
await shot('4_manzana_nueva')
await clic('Registrar suscriptor')
await waitFor(`location.pathname === '/lector/lectura' && document.body.innerText.includes('Nelson Abel Perez')`, 'lectura del suscriptor con manzana nueva')
const nelson = await porCedula('80001648')
if (!nelson || nelson.address !== 'Manzana 21, Lote Casa 24, Barrio Villa Nueva') fail('El suscriptor con manzana nueva no quedó bien en la oficina', { nelson })
const manzanas21 = async () => ((await api('/admin/regions?type=rt', { token: admin })).data ?? []).filter((r) => /manzana 21$/i.test(r.name ?? ''))
if ((await manzanas21()).length !== 1) fail('La oficina debe tener UNA «Manzana 21»', { m: await manzanas21() })

// 7. Sin red, otra casa en «mz 21»: se envía al volver la red y usa la misma manzana
await irAEscanear()
await setOffline(true)
await buscarSerie('26012675')
await waitFor(`!!document.querySelector('[data-testid=scan-new]')`, 'medidor nuevo sin red (7)')
await clic('Registrar suscriptor nuevo')
await llenarRegistro({ cedula: '80001649', escribir: 'mz 21', lectura: '', lote: 'Casa 25', nombre: 'Vecina Sin Red', sugerida: 'Manzana 21', telefono: '3124797139' })
await clic('Registrar suscriptor')
await waitFor(`document.body.innerText.includes('Suscriptor guardado en el celular')`, 'guardado sin red (7)')
await setOffline(false)
await waitFor(`new Promise((r) => { const q = indexedDB.open('undreocol-offline'); q.onsuccess = () => { const c = q.result.transaction('registrations').objectStore('registrations').count(); c.onsuccess = () => r(c.result === 0) } })`, 'el registro con manzana nueva se envía solo', 90000)
const vecina = await porCedula('80001649')
if (!vecina || vecina.address !== 'Manzana 21, Lote Casa 25, Barrio Villa Nueva') fail('El registro sin red con manzana nueva no llegó bien', { vecina })
if ((await manzanas21()).length !== 1) fail('Se creó una «Manzana 21» repetida', { m: await manzanas21() })

const result = { ok: consoleErrors.length === 0, manzanaNueva: nelson.address, rosa: { serie: rosa.meter_serial, lote: rosa.lote, direccion: rosa.address }, consoleErrors }
console.log(JSON.stringify(result, null, 2))
ws.close(); proc.kill('SIGKILL')
process.exit(result.ok ? 0 : 1)
