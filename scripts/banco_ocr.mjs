// Banco de prueba del OCR con fotos REALES de medidores (sin dependencias: Node 22 + Chromium).
//
// Corre en un navegador real el MISMO código del celular (fe/src/app/ocr: rotateImage +
// readMeter) sobre cada foto de una carpeta y la compara con la lectura correcta.
// La carpeta trae las fotos y un cajas.json:
//   { "1": { "archivo": "1.png", "rot": -40, "box": [x0, y0, x1, y1], "lectura": 10 }, ... }
//   rot = grados para enderezar (positivo = contra las agujas del reloj); box = rodillos
//   negros en la foto YA enderezada (píxeles); lectura = m³ correctos.
// Las fotos de campo NO van al repositorio (es público): viven en ~/UndreoCol-fotos-ocr.
//
// Uso (con `npx vite --port 5173` corriendo en fe/):
//   node scripts/banco_ocr.mjs ~/UndreoCol-fotos-ocr [rodillos=5]
import { spawn } from 'node:child_process'
import { readFileSync, rmSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [, , carpeta, rodillosArg] = process.argv
if (!carpeta) { console.error('Uso: node scripts/banco_ocr.mjs <carpeta-con-fotos-y-cajas.json> [rodillos]'); process.exit(2) }
const RODILLOS = Number(rodillosArg ?? 5)
const BIN = process.env.CHROME_BIN ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`
const BASE = process.env.SMOKE_BASE ?? 'http://127.0.0.1:5173'
const cajas = JSON.parse(readFileSync(join(carpeta, 'cajas.json'), 'utf8'))
const perfil = mkdtempSync(join(tmpdir(), 'banco-ocr-'))
const proc = spawn(BIN, ['--remote-debugging-port=9334', '--no-sandbox', '--no-proxy-server', `--user-data-dir=${perfil}`, 'about:blank'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let ws
for (let i = 0; i < 40 && !ws; i++) {
  try {
    const page = (await (await fetch('http://127.0.0.1:9334/json')).json()).find((t) => t.type === 'page')
    if (page) ws = new WebSocket(page.webSocketDebuggerUrl)
  } catch { await sleep(250) }
}
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0
const pendientes = new Map()
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pendientes.has(m.id)) { pendientes.get(m.id)(m); pendientes.delete(m.id) } })
const send = (method, params = {}) => new Promise((r) => { const mid = ++id; pendientes.set(mid, r); ws.send(JSON.stringify({ id: mid, method, params })) })
const evaluar = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'error en la página')
  return r.result?.result?.value
}

await send('Page.navigate', { url: `${BASE}/banco-ocr.html` })
for (let i = 0; i < 120 && !(await evaluar('window.bancoListo === true')); i++) await sleep(250)

let aciertosSin = 0, aciertosCon = 0, rodillosBien = 0, rodillosTotal = 0, falsosSeguros = 0
console.log('foto | correcta | rodillos leídos (confianza)               | sin anterior | con anterior | tiempo')
for (const [nombre, c] of Object.entries(cajas)) {
  const datos = readFileSync(join(carpeta, c.archivo)).toString('base64')
  const tipo = c.archivo.endsWith('.png') ? 'image/png' : 'image/jpeg'
  const url = `data:${tipo};base64,${datos}`
  const correcta = String(c.lectura).padStart(RODILLOS, '0')
  const anterior = Math.max(0, c.lectura - 3)     // la del mes pasado: unos m³ menos
  const sin = await evaluar(`window.bancoLeer(${JSON.stringify(url)}, ${c.rot}, ${JSON.stringify(c.box)}, ${RODILLOS}, null)`)
  const con = await evaluar(`window.bancoLeer(${JSON.stringify(url)}, ${c.rot}, ${JSON.stringify(c.box)}, ${RODILLOS}, ${anterior})`)
  sin.drums.forEach((d, i) => { rodillosTotal++; if (d.digit === correcta[i]) rodillosBien++ })
  const vSin = sin.suggestion?.value ?? null
  const vCon = con.suggestion?.value ?? null
  if (vSin === c.lectura) aciertosSin++
  if (vCon === c.lectura) aciertosCon++
  // Lo peligroso: sugerir un número EQUIVOCADO sin marcar ningún rodillo como dudoso.
  for (const s of [sin.suggestion, con.suggestion]) if (s && s.value !== c.lectura && s.doubtful.length === 0) falsosSeguros++
  const rod = sin.drums.map((d) => `${d.digit ?? '·'}(${Math.round(d.confidence)})`).join(' ')
  const fmt = (s) => s ? `${s.value}${s.doubtful.length ? ' dudoso' : ''}${s.value === c.lectura ? ' ✔' : ' ✘'}` : 'nada'
  console.log(`${nombre.padEnd(4)} | ${String(c.lectura).padEnd(8)} | ${rod.padEnd(42)} | ${fmt(sin.suggestion).padEnd(12)} | ${fmt(con.suggestion).padEnd(12)} | ${sin.elapsedMs} ms`)
}
const n = Object.keys(cajas).length
console.log(`\nRodillos leídos bien: ${rodillosBien}/${rodillosTotal} (${Math.round((100 * rodillosBien) / rodillosTotal)} %)`)
console.log(`Lectura exacta sin lectura anterior: ${aciertosSin}/${n} · con la lectura anterior: ${aciertosCon}/${n}`)
console.log(`Sugerencias EQUIVOCADAS sin aviso de duda: ${falsosSeguros} (debe ser 0)`)
ws.close(); proc.kill(); await sleep(500); try { rmSync(perfil, { recursive: true, force: true }) } catch { /* Chromium aún cerrando */ }
