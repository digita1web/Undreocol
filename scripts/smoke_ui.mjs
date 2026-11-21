// Prueba de humo de la interfaz real (sin dependencias: Node 22 + Chromium).
//
// Controla Chromium headless por el protocolo DevTools: inicia sesión por el
// formulario real, recorre las páginas indicadas, guarda capturas y reporta
// errores de consola y texto visible que aún parezca indonesio.
// Sale con código 1 si el login falla.
//
// Uso (con backend en :8000 y `vite` en :5173 levantados, ver HARNESS.md):
//   CHROME_BIN=/ruta/a/chrome SMOKE_USER=admin SMOKE_PASS=... \
//     node scripts/smoke_ui.mjs /tmp/capturas /admin/inicio /admin/ajustes /sitio
import { spawn } from 'node:child_process'
import { writeFileSync, readFileSync } from 'node:fs'
import { createHash, X509Certificate } from 'node:crypto'

const [, , outDir, ...paths] = process.argv
const BIN = process.env.CHROME_BIN ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`
const BASE = process.env.SMOKE_BASE ?? 'http://127.0.0.1:5173'
import { rmSync } from 'node:fs'
rmSync(`${outDir}/profile`, { recursive: true, force: true }) // perfil limpio: sin sesión previa
// HTTPS con la CA propia de UndreoCol (SMOKE_CA_CERT=root.crt,intermediate.crt) y red local sin proxy.
const caSpki = (process.env.SMOKE_CA_CERT ?? '').split(',').filter(Boolean)
  .map((f) => createHash('sha256').update(new X509Certificate(readFileSync(f.trim())).publicKey.export({ type: 'spki', format: 'der' })).digest('base64')).join(',')
const upstreamProxy = process.env.https_proxy ?? process.env.HTTPS_PROXY ?? ''
const proxyArgs = upstreamProxy ? [`--proxy-server=${upstreamProxy}`, `--proxy-bypass-list=${new URL(BASE).hostname};localhost;127.0.0.1`] : ['--no-proxy-server']
const proc = spawn(BIN, ['--remote-debugging-port=9333', '--no-sandbox', '--window-size=1366,900', ...proxyArgs, ...(caSpki ? [`--ignore-certificate-errors-spki-list=${caSpki}`] : []), `--user-data-dir=${outDir}/profile`, 'about:blank'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let ws
for (let i = 0; i < 40 && !ws; i++) {
  try {
    const targets = await (await fetch('http://127.0.0.1:9333/json')).json()
    const page = targets.find((t) => t.type === 'page')
    if (page) ws = new WebSocket(page.webSocketDebuggerUrl)
  } catch { await sleep(250) }
}
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0
const pending = new Map()
const consoleErrors = []
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data)
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id) }
  if (msg.method === 'Runtime.exceptionThrown') consoleErrors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '))
})
const send = (method, params = {}) => new Promise((r) => { const mid = ++id; pending.set(mid, r); ws.send(JSON.stringify({ id: mid, method, params })) })
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value

await send('Page.enable'); await send('Runtime.enable')
await send('Page.navigate', { url: `${BASE}/login` })
for (let i = 0; i < 40; i++) { if (await evaluate('!!document.querySelector("#login-password")')) break; await sleep(250) }
await evaluate(`(() => {
  const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
  set(document.querySelector('input[autocomplete=username]'), ${JSON.stringify(process.env.SMOKE_USER ?? 'admin')})
  set(document.querySelector('#login-password'), ${JSON.stringify(process.env.SMOKE_PASS ?? '')})
  document.querySelector('form button[type=submit]').click()
})()`)
await sleep(3000)
const report = { afterLoginUrl: await evaluate('location.pathname'), pages: [] }
if (report.afterLoginUrl.endsWith('/login')) {
  const msg = await evaluate('document.body.innerText')
  console.log(JSON.stringify({ error: 'LOGIN FAILED', screen: msg.slice(0, 400), consoleErrors }, null, 2))
  ws.close(); proc.kill(); process.exit(1)
}

const ID_WORDS = /\b(yang|dan|tidak|belum|sudah|pelanggan|petugas|setoran|kwitansi|tagihan|gagal|berhasil|silakan|simpan|pilih|tambah|hapus|lihat|kembali|wilayah|kampung|bulan|tahun|periode|cetak|bayar|bukti|catatan|memuat|desa|warga|halaman|menampilkan|dengan|untuk|atau|Rp|panduan|aktif|nonaktif|laporan|pengaturan|logout|terapkan|tutup|buka|beranda|profil|akun|kas|pengeluaran|pemasukan|lunas|menunggak|dicatat|setor|meteran|pemakaian|keterangan|tanggal|jumlah|nama|alamat|semua|cari|ubah|batal|kirim|unduh|daftar|riwayat|detail|aksi|ringkasan|rekap|bantuan|keluar|masuk|baru|edit|status|tunai|denda|tarif|biaya|rumah|orang|hari|jam|minggu|petunjuk|sukses)\b/i
for (const path of paths) {
  await send('Page.navigate', { url: `${BASE}${path}` }); await sleep(3500)
  const text = await evaluate('document.body.innerText')
  const suspicious = [...new Set(text.split('\n').map((l) => l.trim()).filter((l) => l && ID_WORDS.test(l)))].slice(0, 15)
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  const file = `${outDir}/${path.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root'}.png`
  writeFileSync(file, Buffer.from(shot.result.data, 'base64'))
  report.pages.push({ path, finalPath: await evaluate('location.pathname'), file, suspicious })
}
report.consoleErrors = [...new Set(consoleErrors)].slice(0, 20)
console.log(JSON.stringify(report, null, 2))
ws.close(); proc.kill()
