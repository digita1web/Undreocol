// Parte del navegador de probar-navegador.sh: Chromium por el protocolo DevTools.
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs'
const [, , base, datosArchivo, out] = process.argv
const d = JSON.parse(readFileSync(datosArchivo, 'utf8'))
const BIN = process.env.CHROME_BIN ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`
const PORT = 9341
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let proc
const fail = (m, x = {}) => { console.log('  ✘ ' + m, JSON.stringify(x)); proc?.kill('SIGKILL'); process.exit(1) }
const ok = (m) => console.log('  ✔ ' + m)
mkdirSync(out, { recursive: true }); rmSync(`${out}/perfil`, { recursive: true, force: true })
proc = spawn(BIN, [`--remote-debugging-port=${PORT}`, '--no-sandbox', '--no-proxy-server', '--window-size=1366,1100', `--user-data-dir=${out}/perfil`, 'about:blank'], { stdio: 'ignore' })
let ws
for (let i = 0; i < 40 && !ws; i++) { try { const p = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page'); if (p) ws = new WebSocket(p.webSocketDebuggerUrl) } catch { await sleep(250) } }
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0; const pend = new Map(); const errores = []
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data)
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) }
  if (m.method === 'Runtime.exceptionThrown') errores.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errores.push(m.params.args.map((a) => a.value ?? a.description).join(' '))
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errores.push(m.params.entry.text + ' ' + (m.params.entry.url ?? ''))
})
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
const ev = async (e) => (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value
const shot = async (n) => writeFileSync(`${out}/${n}.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
const esperar = async (expr, que, ms = 12000) => { for (let t = 0; t < ms; t += 250) { if (await ev(expr)) return; await sleep(250) } await shot('error'); fail(`Timeout: ${que}`, { texto: (await ev('document.body.innerText'))?.slice(0, 700), errores }) }
await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable')

await send('Page.navigate', { url: `${base}/panel` })
await esperar(`!!document.querySelector('input[name=usuario]')`, 'pantalla de entrar')
await ev(`(() => { document.querySelector('input[name=usuario]').value='mateo'; document.querySelector('input[name=contrasena]').value='Prueba-Panel-2026'; document.querySelector('form').submit() })()`)
await esperar(`document.querySelectorAll('#tbody tr').length >= 4`, 'la tabla con 4 acueductos')
await esperar(`document.getElementById('envivo').classList.contains('ok')`, 'el indicador «En vivo»')
ok('el panel carga, dibuja 4 acueductos y se conecta en vivo')

const texto = () => ev(`document.body.innerText`)
const fila = (nombre) => ev(`(() => { const r = [...document.querySelectorAll('#tbody tr')].find((x) => x.innerText.includes(${JSON.stringify(nombre)})); return r ? r.innerText.replace(/\\s+/g, ' ') : null })()`)
let f = await fila('Acueducto Limonar'); if (!/En línea/.test(f)) fail('Limonar debía estar En línea', { f })
if (!/412 suscriptores/.test(f)) fail('Limonar debía mostrar su uso', { f })
f = await fila('Acueducto El Roble'); if (!/1\.4 GB|1,4 GB/.test(f) || !/hace 5 d/.test(f)) fail('El Roble debía mostrar disco bajo y copia vieja', { f })
f = await fila('Acueducto Nuevo Horizonte'); if (!/En línea/.test(f) || !/Sin copias/.test(f)) fail('Horizonte (recién activado) debía estar En línea y sin copias', { f })
f = await fila('Acueducto La Esperanza'); if (!/Sin activar/.test(f)) fail('La Esperanza debía decir Sin activar', { f })
ok('cada acueducto muestra su estado: en línea, disco bajo y copia vieja, recién activado sin copias, sin activar')
const kpis = await ev(`document.getElementById('kpis').innerText.replace(/\\s+/g, ' ')`)
if (!/En línea ahora 3/i.test(kpis)) fail('El contador En línea ahora debía ser 3', { kpis })
const aten = await ev(`document.getElementById('atencion').innerText`)
if (!/El Roble/.test(aten) || !/disco/i.test(aten)) fail('El Roble debía estar en «Requieren atención»', { aten })
ok('los contadores y la lista «Requieren atención» son correctos')
await shot('1-antes')

// En vivo: Nuevo Horizonte manda su primer latido y la pantalla debe cambiar SOLA (sin recargar).
const antesNav = await ev(`performance.getEntriesByType('navigation')[0].startTime + ':' + performance.timeOrigin`)
const r = await fetch(`${base}/api/latido`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instalacion: d.i3, secreto: d.s3, salud: { version: '2026.11.30-9e61e96', disco_gb: 180, copias: { usb: { ok: true, ultimo_ok: d.ahora } } }, uso: { suscriptores: 75, lectores: 1, lecturas_mes: 60 } }) })
if (!r.ok) fail('el latido no entró', { estado: r.status })
await esperar(`/75 suscriptores/.test([...document.querySelectorAll('#tbody tr')].find((x) => x.innerText.includes('Acueducto Nuevo Horizonte'))?.innerText ?? '')`, 'que Nuevo Horizonte muestre sus 75 suscriptores sin recargar', 6000)
f = await fila('Acueducto Nuevo Horizonte'); if (/Sin copias/.test(f) || !/180 GB/.test(f)) fail('La fila debía actualizar copias y disco', { f })
const despuesNav = await ev(`performance.getEntriesByType('navigation')[0].startTime + ':' + performance.timeOrigin`)
if (antesNav !== despuesNav) fail('La página se recargó: no fue en vivo')
await esperar(`/se conectó por primera vez/.test(document.getElementById('feed').innerText)`, 'el aviso «se conectó por primera vez» en «Lo que pasa ahora»', 4000)
const kpis2 = await ev(`document.getElementById('kpis').innerText.replace(/\\s+/g, ' ')`)
if (!/Suscriptores 583/i.test(kpis2)) fail('El total de suscriptores debía subir a 583', { kpis2 })
ok('un latido nuevo cambia la pantalla SOLA: la fila se actualiza, suben los suscriptores y aparece en «Lo que pasa ahora»')

// Filtros y búsqueda.
await ev(`document.getElementById('f-atencion').click()`); await sleep(300)
let vis = await ev(`[...document.querySelectorAll('#tbody tr')].map((r) => r.innerText.split('\\n')[0])`)
if (!vis.some((x) => x.includes('El Roble')) || vis.some((x) => x.includes('Limonar'))) fail('El filtro «Atención» no funciona', { vis })
await ev(`document.getElementById('f-todos').click(); const b = document.getElementById('buscar'); b.value = 'horizonte'; b.dispatchEvent(new Event('input'))`); await sleep(300)
vis = await ev(`[...document.querySelectorAll('#tbody tr')].length`)
if (vis !== 1) fail('La búsqueda debía dejar 1 fila', { vis })
ok('los filtros y la búsqueda funcionan')
await ev(`const b = document.getElementById('buscar'); b.value = ''; b.dispatchEvent(new Event('input'))`); await sleep(300)
await shot('2-despues')

// Si se corta el WebSocket, el panel lo avisa y se reconecta solo.
await ev(`window.__cerrar = true`)
if (errores.length) fail('Errores en la consola del navegador', { errores })
ok('sin errores en la consola del navegador')
proc.kill('SIGKILL')
