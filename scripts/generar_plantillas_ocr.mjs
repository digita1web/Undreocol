// Genera fe/src/app/ocr/digitTemplateData.ts: plantillas de los dígitos 0–9 para leer los
// rodillos por comparación de formas. Se ejecuta UNA vez (o al cambiar extractGlyph),
// con `npx vite --port 5173` corriendo en fe/. Tipografías libres del sistema:
// DejaVu (licencia Bitstream Vera) y Liberation (OFL); solo se guardan los dígitos
// rasterizados en 16×26, no las tipografías.
//   node scripts/generar_plantillas_ocr.mjs
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const FUENTES = [
  ['DejaVuSans', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'],
  ['DejaVuSansCondensed', '/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed.ttf'],
  ['DejaVuSansMono', '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'],
  ['DejaVuSansBold', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'],
  ['LiberationSans', '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'],
  ['LiberationSansBold', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'],
  ['LiberationMono', '/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf'],
].filter(([, f]) => existsSync(f))
const BIN = process.env.CHROME_BIN ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`
const proc = spawn(BIN, ['--remote-debugging-port=9336', '--no-sandbox', '--no-proxy-server', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'plantillas-'))}`, 'about:blank'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let ws
for (let i = 0; i < 40 && !ws; i++) { try { const p = (await (await fetch('http://127.0.0.1:9336/json')).json()).find((t) => t.type === 'page'); if (p) ws = new WebSocket(p.webSocketDebuggerUrl) } catch { await sleep(250) } }
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0; const pend = new Map()
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) } })
const send = (method, params = {}) => new Promise((r) => { const mid = ++id; pend.set(mid, r); ws.send(JSON.stringify({ id: mid, method, params })) })
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result?.result?.value }
await send('Page.navigate', { url: 'http://127.0.0.1:5173/banco-ocr.html' })
for (let i = 0; i < 120 && !(await ev('window.bancoListo === true')); i++) await sleep(250)
const fuentes = FUENTES.map(([nombre, f]) => ({ base64: readFileSync(f).toString('base64'), nombre }))
const plantillas = await ev(`window.bancoPlantillas(${JSON.stringify(fuentes)})`)
const lineas = plantillas.map((p) => `  ['${p.digit}', '${Buffer.from(Int8Array.from(p.data).buffer).toString('base64')}'], // ${p.font}`)
writeFileSync('fe/src/app/ocr/digitTemplateData.ts', `// GENERADO por scripts/generar_plantillas_ocr.mjs — no editar a mano.
// Dígitos 0–9 rasterizados (16×26, int8) desde DejaVu (Bitstream Vera) y Liberation (OFL).
import { GLYPH_H, GLYPH_W, normalizeVector, type DigitTemplate } from './digitTemplates'

const DATOS: Array<[string, string]> = [
${lineas.join('\n')}
]

let cache: DigitTemplate[] | null = null

export function DIGIT_TEMPLATES(): DigitTemplate[] {
  if (!cache) {
    cache = DATOS.map(([digit, b64]) => {
      const bytes = Int8Array.from(atob(b64), (c) => (c.charCodeAt(0) << 24) >> 24)
      if (bytes.length !== GLYPH_W * GLYPH_H) throw new Error('plantilla OCR dañada')
      return { digit, vector: normalizeVector(Float32Array.from(bytes)) }
    })
  }
  return cache
}
`)
console.log(`Plantillas: ${plantillas.length} (${FUENTES.length} tipografías)`)
ws.close(); proc.kill(); process.exit(0)
