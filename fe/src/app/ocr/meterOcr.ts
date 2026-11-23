import type { Worker as TesseractWorker } from 'tesseract.js'
import { DIGIT_TEMPLATES } from './digitTemplateData'
import { extractGlyph, matchGlyph, templateConfidence } from './digitTemplates'
import { bestCandidate, combineReadings, findDrumCenters, normalizeBackground, prepareDrumCell, suggestReading, THRESHOLD_OFFSETS, type DrumReading, type Gray, type MeterSuggestion } from './meterImage'

/**
 * Offline OCR of odometer water meters, in the phone.
 *
 * Engine: Tesseract.js (Apache-2.0), files served from /ocr/ (see
 * scripts/copy-ocr-assets.mjs) and cached by the service worker on first use
 * with signal, so recognition works without internet afterwards. The English
 * LSTM model is restricted to digits.
 *
 * Method (validated on the Rain Meter LXSG-13D1 photo): the reader frames
 * only the black (integer m³) drums; the box is split into `drums` equal
 * cells; each cell is cleaned (Otsu, border blobs removed) and read as a
 * single character with several thresholds; unreadable drums are completed
 * from the previous reading and flagged. The reader always confirms.
 */

/** Normalised (0..1) crop box over the black drums. */
export type CropBox = { height: number; width: number; x: number; y: number }

export type OcrResult = { drums: DrumReading[]; elapsedMs: number; suggestion: MeterSuggestion | null }

let workerPromise: Promise<TesseractWorker> | null = null

function supportsWasmSimd(): boolean {
  try {
    // Smallest module using a v128 instruction (from wasm-feature-detect).
    return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]))
  } catch {
    return false
  }
}

/** Creates (once) the OCR worker. First call downloads ~6 MB (cached afterwards). */
export function getOcrWorker(): Promise<TesseractWorker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker, OEM, PSM } = await import('tesseract.js')
      const core = supportsWasmSimd() ? 'tesseract-core-simd-lstm.js' : 'tesseract-core-lstm.js'
      const worker = await createWorker('eng', OEM.LSTM_ONLY, {
        corePath: `/ocr/${core}`,
        gzip: true,
        langPath: '/ocr',
        workerBlobURL: false,
        workerPath: '/ocr/worker.min.js',
      })
      await worker.setParameters({ tessedit_char_whitelist: '0123456789', tessedit_pageseg_mode: PSM.SINGLE_CHAR })
      return worker
    })().catch((error: unknown) => {
      workerPromise = null
      throw error
    })
  }
  return workerPromise
}

/** Downloads/initialises the engine while there is signal (call on app start). */
export function warmUpOcr() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return
  void getOcrWorker().catch(() => undefined)
}

/** Alto de trabajo del recuadro (px): suficiente para Tesseract y rápido en el celular. */
const WORK_HEIGHT = 96

/**
 * Recorta el recuadro (con un margen, porque el lector nunca lo dibuja exacto) a un alto
 * fijo y lo pasa a gris. Los píxeles rojos (rodillos de decimales) se vuelven blancos:
 * los rodillos negros nunca son rojos.
 */
function cropGray(source: CanvasImageSource, sx: number, sy: number, sw: number, sh: number): Gray {
  const scale = WORK_HEIGHT / sh
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(16, Math.round(sw * scale))
  canvas.height = WORK_HEIGHT
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
  const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data
  const data = new Uint8ClampedArray(canvas.width * canvas.height)
  for (let i = 0, p = 0; i < data.length; i++, p += 4) {
    const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2]
    data[i] = r > g + 45 && r > b + 45 ? 255 : (r * 299 + g * 587 + b * 114) / 1000
  }
  return { data, height: canvas.height, width: canvas.width }
}

function sliceGray(gray: Gray, x0: number, x1: number): Gray {
  const a = Math.max(0, Math.round(x0))
  const b = Math.min(gray.width, Math.round(x1))
  const width = Math.max(4, b - a)
  const data = new Uint8ClampedArray(width * gray.height).fill(255)
  for (let y = 0; y < gray.height; y++) {
    for (let x = 0; x < width && a + x < gray.width; x++) data[y * width + x] = gray.data[y * gray.width + a + x]
  }
  return { data, height: gray.height, width }
}

/** Gris con margen blanco (Tesseract lee mejor un carácter con aire alrededor). */
function padGray(gray: Gray, margin: number): Gray {
  const width = gray.width + margin * 2
  const height = gray.height + margin * 2
  const data = new Uint8ClampedArray(width * height).fill(255)
  for (let y = 0; y < gray.height; y++) data.set(gray.data.subarray(y * gray.width, (y + 1) * gray.width), (y + margin) * width + margin)
  return { data, height, width }
}

export function grayToCanvas(gray: { data: Uint8ClampedArray; height: number; width: number }): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = gray.width
  canvas.height = gray.height
  const context = canvas.getContext('2d')!
  const image = context.createImageData(gray.width, gray.height)
  for (let i = 0, p = 0; i < gray.data.length; i++, p += 4) {
    image.data[p] = image.data[p + 1] = image.data[p + 2] = gray.data[i]
    image.data[p + 3] = 255
  }
  context.putImageData(image, 0, 0)
  return canvas
}

/**
 * Prepara una celda (gris, iluminación compensada) por rodillo: recorta el recuadro con
 * margen, compensa sombras/reflejos y ubica cada rodillo (o divide en partes iguales).
 */
export function prepareCells(image: ImageBitmap | HTMLImageElement | HTMLCanvasElement, box: CropBox, drums: number): Gray[] {
  const width = 'naturalWidth' in image ? image.naturalWidth : image.width
  const height = 'naturalHeight' in image ? image.naturalHeight : image.height
  const marginX = box.width * width * 0.06
  const marginY = box.height * height * 0.1
  const left = Math.max(0, box.x * width - marginX)
  const top = Math.max(0, box.y * height - marginY)
  const right = Math.min(width, (box.x + box.width) * width + marginX)
  const bottom = Math.min(height, (box.y + box.height) * height + marginY)
  const region = normalizeBackground(cropGray(image, left, top, right - left, bottom - top))
  const found = findDrumCenters(region, drums)
  const scale = region.width / (right - left)
  const innerLeft = (box.x * width - left) * scale
  const nominal = (box.width * width * scale) / drums
  const centers = found?.centers ?? Array.from({ length: drums }, (_, k) => innerLeft + nominal * (k + 0.5))
  const pitch = found?.pitch ?? nominal
  return centers.map((center) => sliceGray(region, center - pitch * 0.42, center + pitch * 0.42))
}

/**
 * Reads the black drums inside `box` of the image.
 * @param drums number of integer (black) drums of the meter model
 * @param previous previous reading (completes unreadable drums), if any
 *
 * 1. Recorta el recuadro con margen y compensa la iluminación (sombras, reflejos).
 * 2. Busca dónde está cada rodillo (si no se puede, divide el recuadro en partes iguales).
 * 3. Cada rodillo se lee como un solo dígito con varias versiones de la imagen (gris
 *    compensado y blanco/negro con 3 umbrales) y gana la de mayor confianza.
 */
export async function readMeter(image: ImageBitmap | HTMLImageElement | HTMLCanvasElement, box: CropBox, drums: number, previous: number | null): Promise<OcrResult> {
  const started = performance.now()
  const worker = await getOcrWorker()
  const cells = prepareCells(image, box, drums)
  const readings: DrumReading[] = []
  for (const cell of cells) {
    const variants = [padGray(cell, Math.round(cell.height * 0.2)), ...THRESHOLD_OFFSETS.map((offset) => prepareDrumCell(cell, offset))]
    const candidates: DrumReading[] = []
    for (const variant of variants) {
      const { data } = await worker.recognize(grayToCanvas(variant))
      const text = data.text.trim()
      candidates.push({ confidence: data.confidence, digit: /^\d$/.test(text) ? text : null })
      if (candidates.at(-1)!.digit !== null && candidates.at(-1)!.confidence >= 90) break // confident enough: skip the other variants
    }
    // Segunda opinión: comparación de formas con las plantillas de 0–9.
    const glyph = extractGlyph(cell)
    const shape = glyph ? matchGlyph(glyph, DIGIT_TEMPLATES()) : null
    readings.push(combineReadings(bestCandidate(candidates), shape ? { confidence: templateConfidence(shape.score, shape.margin), digit: shape.digit } : null))
  }

  return { drums: readings, elapsedMs: Math.round(performance.now() - started), suggestion: suggestReading(readings, previous) }
}
