// Copies the offline OCR engine (Tesseract.js, Apache-2.0) and the English
// LSTM model (digits only are used) from node_modules into public/ocr/, so the
// phone can download them once and recognise meters without internet.
// Runs before `dev` and `build`; public/ocr/ is not committed (see .gitignore).
import { copyFileSync, mkdirSync, existsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'public', 'ocr')
const files = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.js', 'tesseract-core-simd-lstm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm', 'tesseract-core-simd-lstm.wasm'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.js', 'tesseract-core-lstm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm', 'tesseract-core-lstm.wasm'],
  ['node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
]

mkdirSync(out, { recursive: true })
let total = 0
for (const [from, to] of files) {
  const source = join(root, from)
  if (!existsSync(source)) {
    console.error(`[ocr] Falta ${from}. Ejecute "npm ci".`)
    process.exit(1)
  }
  copyFileSync(source, join(out, to))
  total += statSync(source).size
}
console.log(`[ocr] ${files.length} archivos copiados a public/ocr (${(total / 1048576).toFixed(1)} MB)`)
