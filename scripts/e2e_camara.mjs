// Prueba de punta a punta del «semáforo» de la cámara (app del lector), en navegador real.
//
// La cámara del navegador se reemplaza por un video hecho con una foto real de medidor
// (scripts/fixtures/medidor_rain_lxsg13d1.jpg), en cuatro versiones:
//  1. Bien encuadrada  → se pone VERDE y la foto se toma sola.
//  2. Oscura           → ROJO «Muy oscuro».
//  3. Muy lejos        → ROJO «Acérquese».
//  3b. Mancha de reflejo → AMARILLO «Hay reflejo» (no dispara sola).
//  4. Bien encuadrada con «Foto automática» apagada → VERDE pero espera el botón.
// Mismo montaje que e2e_escanear.mjs (versión compilada en :4173, backend en :8000, base LIMPIA).
// Necesita python3 con Pillow para armar los videos.
// Uso: ADMIN_PASS=... node scripts/e2e_camara.mjs /tmp/capturas   (sale con 1 si algo falla)

import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const outDir = process.argv[2] ?? '/tmp/e2e-camara'
const API = process.env.API_BASE ?? 'http://127.0.0.1:8000/api'
const WEB = process.env.PREVIEW_BASE ?? 'http://127.0.0.1:4173'
const ADMIN_PASS = process.env.ADMIN_PASS ?? ''
const NUEVA = 'Admin-Camara-1'
const READER = 'lector_camara'
const READER_PASS = 'Lector-Camara-1'
const FOTO = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/medidor_rain_lxsg13d1.jpg')
const BIN = process.env.CHROME_BIN ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`
const PORT = 9348
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let proc = null
const fail = (msg, extra = {}) => { console.log(JSON.stringify({ ok: false, error: msg, ...extra }, null, 2)); proc?.kill('SIGKILL'); process.exit(1) }
async function api(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(`${API}${path}`, { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) fail(`API ${method} ${path} -> ${res.status}`, { json })
  return json
}
const login = (u, p) => api('/auth/login', { method: 'POST', body: { login: u, password: p } })

// ---------- Videos de prueba (Y4M, 720×1280, el medidor a la altura del círculo guía) ----------
mkdirSync(outDir, { recursive: true })
const py = spawnSync('python3', ['-I', '-c', `
import sys
from PIL import Image, ImageEnhance, ImageDraw, ImageFilter
foto, salida = sys.argv[1], sys.argv[2]
im = Image.open(foto).convert('RGB')
W, H = 720, 1280
def lienzo(escala, luz=1.0):
    fondo = Image.new('RGB', (W, H), (90, 80, 70))
    lado = int(W * escala)
    fondo.paste(im.resize((lado, lado)), ((W - lado) // 2, int(H * 0.44) - lado // 2))
    return ImageEnhance.Brightness(fondo).enhance(luz)
def y4m(img, nombre):
    Y, U, V = img.convert('YCbCr').split()
    U, V = U.resize((W // 2, H // 2)), V.resize((W // 2, H // 2))
    with open(salida + '/' + nombre + '.y4m', 'wb') as o:
        o.write(('YUV4MPEG2 W%d H%d F30:1 Ip A1:1 C420jpeg\\n' % (W, H)).encode())
        for _ in range(2):
            o.write(b'FRAME\\n' + Y.tobytes() + U.tobytes() + V.tobytes())
y4m(lienzo(0.95), 'bien')
y4m(lienzo(0.95, 0.3), 'oscura')
y4m(lienzo(0.2), 'lejos')
# Reflejo: medidor con luz normal y una mancha blanca encima (como el sol en el vidrio).
r = lienzo(0.95, 0.75)
mancha = Image.new('L', (W, H), 0)
ImageDraw.Draw(mancha).ellipse((300, 470, 470, 590), fill=255)
r.paste(Image.new('RGB', (W, H), (255, 255, 255)), (0, 0), mancha.filter(ImageFilter.GaussianBlur(6)))
y4m(r, 'reflejo')
`, FOTO, outDir], { encoding: 'utf8' })
if (py.status !== 0) fail('No se pudieron armar los videos (¿python3 con Pillow?)', { stderr: py.stderr })

// ---------- Preparación (base limpia) ----------
const l = await login('admin', ADMIN_PASS)
if (l.must_change_password) await api('/auth/change-password', { token: l.token, method: 'POST', body: { current_password: ADMIN_PASS, password: NUEVA, password_confirmation: NUEVA } })
const admin = (await login('admin', l.must_change_password ? NUEVA : ADMIN_PASS)).token
const sector = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Sector Cam', type: 'dusun' } })).data.id
const zona = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Zona Cam', code: 'Zona Cam', type: 'rw', parent_id: sector } })).data.id
const manzana = (await api('/admin/regions', { token: admin, method: 'POST', body: { name: 'Manzana 9', code: 'Manzana 9', kampung: 'Centro', type: 'rt', parent_id: zona } })).data.id
const creado = await api('/admin/officers', { token: admin, method: 'POST', body: { name: 'Lector Cam', phone: '3007770000', username: READER, status: 'aktif', region_ids: [manzana] } })
const f = await login(READER, creado.temporary_password)
await api('/auth/change-password', { token: f.token, method: 'POST', body: { current_password: creado.temporary_password, password: READER_PASS, password_confirmation: READER_PASS } })

// ---------- Una sesión de navegador por video ----------
async function probar(video, { auto = true } = {}) {
  if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true, () => false)) fail(`El puerto ${PORT} ya está en uso.`)
  rmSync(`${outDir}/perfil-camara`, { recursive: true, force: true })
  proc = spawn(BIN, [`--remote-debugging-port=${PORT}`, '--no-sandbox', '--window-size=412,900', '--no-proxy-server', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${outDir}/${video}.y4m`, `--user-data-dir=${outDir}/perfil-camara`, 'about:blank'], { stdio: 'ignore' })
  let ws
  for (let i = 0; i < 40 && !ws; i++) { try { const pg = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page'); if (pg) ws = new WebSocket(pg.webSocketDebuggerUrl) } catch { await sleep(250) } }
  if (!ws) fail('No abrió el navegador')
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  let id = 0
  const pend = new Map()
  const errores = []
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) }
    if (m.method === 'Runtime.exceptionThrown') errores.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
  })
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
  const ev = async (x) => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value
  const waitFor = async (x, what, ms = 20000) => { for (let t = 0; t < ms; t += 250) { if (await ev(x)) return; await sleep(250) } fail(`[${video}] Timeout esperando: ${what}`, { errores }) }
  const SET = `const setVal=(el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}))};`
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 900, deviceScaleFactor: 1, mobile: true })
  await send('Page.navigate', { url: `${WEB}/login` })
  await waitFor('!!document.querySelector("#login-password")', 'login')
  if (!auto) await ev(`localStorage.setItem('undreocol.camara.auto','no')`)
  await ev(`(()=>{${SET}setVal(document.querySelector('input[autocomplete=username]'),${JSON.stringify(READER)});setVal(document.querySelector('#login-password'),${JSON.stringify(READER_PASS)});document.querySelector('form button[type=submit]').click()})()`)
  await waitFor('location.pathname==="/lector/inicio"', 'inicio del lector')
  await send('Page.navigate', { url: `${WEB}/lector/escanear` })
  await waitFor(`!!document.querySelector('[data-testid=camera-open]')`, 'Escanear')
  await ev(`document.querySelector('[data-testid=camera-open]').click()`)
  await waitFor(`document.querySelector('.camera-viewer video')?.videoWidth > 0`, 'visor de cámara', 10000)
  const aro = await ev(`(()=>{const b=document.querySelector('.camera-aro').getBoundingClientRect();return b.left>=0&&b.right<=innerWidth})()`)
  const vistos = []
  let foto = false
  for (let t = 0; t < 5000; t += 250) {
    const e = await ev(`(()=>{const s=document.querySelector('[data-testid=camera-semaforo]');return s?s.dataset.nivel+' | '+s.textContent:null})()`)
    if (e && vistos.at(-1) !== e) vistos.push(e)
    if (await ev(`!!document.querySelector('[data-testid=serial-photo-preview]')`)) { foto = true; break }
    await sleep(250)
  }
  proc.kill('SIGKILL')
  await sleep(500)
  return { aroCabe: aro, errores, foto, vistos, ultimo: vistos.at(-1) ?? '' }
}

const resultados = {}
const bien = resultados.bien = await probar('bien')
if (!bien.vistos.some((v) => v.startsWith('verde')) || !bien.foto) fail('Bien encuadrada: no se puso verde o no tomó la foto sola', { resultados })
const oscura = resultados.oscura = await probar('oscura')
if (!oscura.ultimo.startsWith('rojo | Muy oscuro') || oscura.foto) fail('Oscura: debía quedar en rojo «Muy oscuro» sin foto', { resultados })
const lejos = resultados.lejos = await probar('lejos')
if (!lejos.ultimo.startsWith('rojo | Acérquese') || lejos.foto) fail('Lejos: debía quedar en rojo «Acérquese» sin foto', { resultados })
const reflejo = resultados.reflejo = await probar('reflejo')
if (!reflejo.ultimo.startsWith('amarillo | Hay reflejo') || reflejo.foto) fail('Reflejo: debía quedar en amarillo «Hay reflejo» sin foto', { resultados })
const manual = resultados.manual = await probar('bien', { auto: false })
if (!manual.ultimo.startsWith('verde | ¡Listo! Pulse el botón') || manual.foto) fail('Sin foto automática: debía ponerse verde y esperar el botón', { resultados })
for (const [nombre, r] of Object.entries(resultados)) {
  if (!r.aroCabe) fail(`${nombre}: el círculo guía no cabe en la pantalla`, { resultados })
  if (r.errores.length) fail(`${nombre}: errores en la página`, { resultados })
}
console.log(JSON.stringify({ ok: true, resultados }, null, 2))
process.exit(0)
