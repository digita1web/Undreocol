import type { Worker as TesseractWorker } from 'tesseract.js'
import { bestCandidate, prepareDrumCell, suggestReading, THRESHOLD_OFFSETS, toGray, type DrumReading, type MeterSuggestion } from './meterImage'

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

function cellCanvas(source: CanvasImageSource, sx: number, sy: number, sw: number, sh: number): HTMLCanvasElement {
  // Normalise the cell height to 80 px (good size for Tesseract).
  const scale = 80 / sh
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(8, Math.round(sw * scale))
  canvas.height = 80
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
  return canvas
}

function grayToCanvas(gray: { data: Uint8ClampedArray; height: number; width: number }): HTMLCanvasElement {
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
 * Reads the black drums inside `box` of the image.
 * @param drums number of integer (black) drums of the meter model
 * @param previous previous reading (completes unreadable drums), if any
 */
export async function readMeter(image: ImageBitmap | HTMLImageElement | HTMLCanvasElement, box: CropBox, drums: number, previous: number | null): Promise<OcrResult> {
  const started = performance.now()
  const worker = await getOcrWorker()
  const width = 'naturalWidth' in image ? image.naturalWidth : image.width
  const height = 'naturalHeight' in image ? image.naturalHeight : image.height
  const left = box.x * width
  const top = box.y * height
  const boxWidth = box.width * width
  const boxHeight = box.height * height
  const cellWidth = boxWidth / drums
  const inset = cellWidth * 0.15

  const readings: DrumReading[] = []
  for (let index = 0; index < drums; index++) {
    const canvas = cellCanvas(image, left + index * cellWidth + inset, top, Math.max(2, cellWidth - 2 * inset), boxHeight)
    const pixels = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height)
    const gray = toGray(pixels.data, canvas.width, canvas.height)
    const candidates: DrumReading[] = []
    for (const offset of THRESHOLD_OFFSETS) {
      const { data } = await worker.recognize(grayToCanvas(prepareDrumCell(gray, offset)))
      const text = data.text.trim()
      candidates.push({ confidence: data.confidence, digit: /^\d$/.test(text) ? text : null })
      if (candidates.at(-1)!.confidence >= 90) break // confident enough: skip the other variants
    }
    readings.push(bestCandidate(candidates))
  }

  return { drums: readings, elapsedMs: Math.round(performance.now() - started), suggestion: suggestReading(readings, previous) }
}
