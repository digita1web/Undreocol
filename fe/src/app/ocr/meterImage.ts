/**
 * Pure image processing for reading odometer-style water meters (no DOM, no
 * dependencies): the same code runs in the phone (canvas pixels) and in the
 * Node prototype/tests.
 *
 * Pipeline per drum (cell):
 *  1. grayscale, 2. Otsu threshold (automatic, robust to light), 3. dark
 *     digits on white, 4. remove dark blobs touching the cell border — the
 *     drum frame and the half-visible neighbour digit of a rolling drum —
 *     so only the centred digit remains, 5. add a white margin for the OCR.
 */

export type Gray = { data: Uint8ClampedArray; height: number; width: number }

/** RGBA (canvas ImageData layout) -> grayscale luminance. */
export function toGray(rgba: Uint8ClampedArray, width: number, height: number): Gray {
  const data = new Uint8ClampedArray(width * height)
  for (let i = 0, p = 0; i < data.length; i++, p += 4) {
    data[i] = (rgba[p] * 299 + rgba[p + 1] * 587 + rgba[p + 2] * 114) / 1000
  }
  return { data, height, width }
}

/** Otsu's method: threshold that best separates dark and light pixels. */
export function otsuThreshold(gray: Gray): number {
  const histogram = new Array<number>(256).fill(0)
  for (const value of gray.data) histogram[value]++
  const total = gray.data.length
  let sum = 0
  for (let t = 0; t < 256; t++) sum += t * histogram[t]
  let sumBackground = 0
  let weightBackground = 0
  let best = 127
  let bestVariance = -1
  for (let t = 0; t < 256; t++) {
    weightBackground += histogram[t]
    if (weightBackground === 0) continue
    const weightForeground = total - weightBackground
    if (weightForeground === 0) break
    sumBackground += t * histogram[t]
    const meanBackground = sumBackground / weightBackground
    const meanForeground = (sum - sumBackground) / weightForeground
    const variance = weightBackground * weightForeground * (meanBackground - meanForeground) ** 2
    if (variance > bestVariance) {
      bestVariance = variance
      best = t
    }
  }
  return best
}

/** Binary mask: 1 = ink (dark), 0 = paper. */
export function binarize(gray: Gray, threshold = otsuThreshold(gray)): Uint8Array {
  const mask = new Uint8Array(gray.data.length)
  for (let i = 0; i < gray.data.length; i++) mask[i] = gray.data[i] <= threshold ? 1 : 0
  return mask
}

/**
 * Removes ink blobs that touch the border (frame, half-visible neighbour
 * digit). Keeps a blob touching the border only if it also reaches the
 * centre band — that is the digit itself, slightly cropped.
 */
export function clearBorderBlobs(mask: Uint8Array, width: number, height: number): Uint8Array {
  const out = mask.slice()
  const seen = new Uint8Array(mask.length)
  const stack: number[] = []
  const centreTop = Math.floor(height * 0.35)
  const centreBottom = Math.ceil(height * 0.65)
  const centreLeft = Math.floor(width * 0.3)
  const centreRight = Math.ceil(width * 0.7)

  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue
    const blob: number[] = []
    let touchesBorder = false
    let reachesCentre = false
    stack.push(start)
    seen[start] = 1
    while (stack.length) {
      const index = stack.pop()!
      blob.push(index)
      const x = index % width
      const y = (index - x) / width
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) touchesBorder = true
      if (y >= centreTop && y <= centreBottom && x >= centreLeft && x <= centreRight) reachesCentre = true
      const neighbours = [index - 1, index + 1, index - width, index + width]
      for (const n of neighbours) {
        if (n < 0 || n >= mask.length || seen[n] || !mask[n]) continue
        const nx = n % width
        if (Math.abs(nx - x) > 1) continue // no wrap-around between rows
        seen[n] = 1
        stack.push(n)
      }
    }
    // Also drop tiny specks (noise).
    if ((touchesBorder && !reachesCentre) || blob.length < (width * height) / 400) {
      for (const index of blob) out[index] = 0
    }
  }
  return out
}

/** 3x3 erosion: thins ink, breaking thin bridges (digit <-> neighbour arc). */
export function erode(mask: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(mask.length)
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      let all = 1
      for (let dy = -1; dy <= 1 && all; dy++) for (let dx = -1; dx <= 1; dx++) if (!mask[(y + dy) * width + x + dx]) { all = 0; break }
      out[y * width + x] = all
    }
  }
  return out
}

/** 3x3 dilation, restricted to the original ink (reconstruction). */
export function dilateWithin(mask: Uint8Array, original: Uint8Array, width: number, height: number, times: number): Uint8Array {
  let current = mask
  for (let t = 0; t < times; t++) {
    const next = current.slice()
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x
        if (current[i] || !original[i]) continue
        if ((x > 0 && current[i - 1]) || (x < width - 1 && current[i + 1]) || (y > 0 && current[i - width]) || (y < height - 1 && current[i + width])) next[i] = 1
      }
    }
    current = next
  }
  return current
}

/** Mask -> grayscale image (black ink on white) with a white margin. */
export function maskToPaddedGray(mask: Uint8Array, width: number, height: number, margin: number): Gray {
  const w = width + margin * 2
  const h = height + margin * 2
  const data = new Uint8ClampedArray(w * h).fill(255)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x]) data[(y + margin) * w + x + margin] = 0
    }
  }
  return { data, height: h, width: w }
}

/** Share of ink pixels; an empty cell (only paper) yields ~0. */
export function inkRatio(mask: Uint8Array): number {
  let ink = 0
  for (const value of mask) ink += value
  return ink / mask.length
}

/** Full per-cell pipeline. */
export function prepareDrumCell(gray: Gray, thresholdOffset = 0): Gray {
  const ink = binarize(gray, Math.max(0, Math.min(255, otsuThreshold(gray) + thresholdOffset)))
  // Opening: separate thin bridges, drop border blobs, then grow the kept
  // blobs back inside the original ink so the digit keeps its shape.
  const opened = clearBorderBlobs(erode(ink, gray.width, gray.height), gray.width, gray.height)
  const mask = dilateWithin(opened, ink, gray.width, gray.height, 3)
  return maskToPaddedGray(mask, gray.width, gray.height, Math.round(gray.height * 0.2))
}

/** Threshold offsets tried per drum; the most confident reading wins. */
export const THRESHOLD_OFFSETS = [0, -25, 25]

export type DrumReading = { confidence: number; digit: string | null }

/** Best candidate per drum (highest confidence among the variants). */
export function bestCandidate(candidates: DrumReading[]): DrumReading {
  return candidates.filter((c) => c.digit !== null).sort((a, b) => b.confidence - a.confidence)[0] ?? { confidence: 0, digit: null }
}

/**
 * Une las dos lecturas de un rodillo: Tesseract y la comparación de formas.
 * - Coinciden: el dígito es confiable (la mejor de las dos confianzas, al menos 80).
 * - Solo una leyó algo: se usa, con su propia confianza.
 * - No coinciden: gana la de mayor confianza, pero queda DUDOSO (máximo 40): el lector
 *   debe mirarlo. Así una sola lectura no puede proponer con seguridad un número malo.
 */
export function combineReadings(ocr: DrumReading, shape: DrumReading | null): DrumReading {
  if (!shape || shape.digit === null) return ocr.digit === null ? ocr : { ...ocr, confidence: Math.min(ocr.confidence, 59) }
  if (ocr.digit === null) return { confidence: Math.min(shape.confidence, 59), digit: shape.digit }
  if (ocr.digit === shape.digit) return { confidence: Math.max(80, ocr.confidence, shape.confidence), digit: ocr.digit }
  const winner = shape.confidence >= ocr.confidence ? shape : ocr
  return { confidence: Math.min(40, winner.confidence), digit: winner.digit }
}

export type MeterSuggestion = {
  /** Lowest confidence among the drums (0-100). */
  confidence: number
  digits: string[]
  /** Positions completed from the previous reading or read with low confidence. */
  doubtful: number[]
  value: number
}

/**
 * Combines the drums with the previous reading. Odometer drums on the left
 * (most significant) rarely change between two monthly readings, so an
 * unreadable drum is completed from the previous reading and flagged as
 * doubtful. Returns null when too few drums were read to be useful.
 */
export function suggestReading(drums: DrumReading[], previous: number | null, minConfidence = 60): MeterSuggestion | null {
  const n = drums.length
  if (n === 0) return null
  const previousDigits = previous !== null && previous >= 0 ? String(previous).padStart(n, '0').slice(-n).split('') : null
  const digits: string[] = []
  const doubtful: number[] = []
  let readCount = 0
  drums.forEach((drum, index) => {
    // Los rodillos de la izquierda casi nunca cambian en un mes: si uno sale dudoso y hay
    // lectura anterior, se toma el de la lectura anterior (y sigue marcado como dudoso).
    // Además, el medidor solo avanza: en un mes un rodillo de la izquierda sube a lo sumo
    // uno. Otro valor es un error de lectura (o pide revisar): se toma el anterior, dudoso.
    const leading = index < n - 2
    const impossible = leading && previousDigits !== null && drum.digit !== null
      && drum.digit !== previousDigits[index] && Number(drum.digit) !== (Number(previousDigits[index]) + 1) % 10
    if (drum.digit !== null && leading && previousDigits && (drum.confidence < minConfidence || impossible)) {
      digits.push(previousDigits[index])
      readCount++
      doubtful.push(index)
    } else if (drum.digit !== null) {
      digits.push(drum.digit)
      readCount++
      if (drum.confidence < minConfidence) doubtful.push(index)
    } else if (previousDigits) {
      digits.push(previousDigits[index])
      doubtful.push(index)
    } else {
      digits.push('?')
      doubtful.push(index)
    }
  })
  if (readCount === 0 || digits.includes('?')) return null
  const confidence = Math.round(Math.min(...drums.map((d) => (d.digit === null ? 0 : d.confidence))))
  const value = Number(digits.join(''))
  // Sentido común: el medidor no retrocede. Menor que la lectura anterior = los últimos
  // rodillos están mal leídos: se marcan para que el lector los revise.
  if (previous !== null && value < previous) {
    for (const index of [n - 2, n - 1]) if (index >= 0 && !doubtful.includes(index)) doubtful.push(index)
  }
  return { confidence, digits, doubtful: doubtful.sort((a, b) => a - b), value }
}

/**
 * Turns the per-drum digits into the billable reading (integer m³):
 * "00012" -> 12. Returns null if any drum could not be read.
 */
export function drumsToReading(digits: Array<string | null>): number | null {
  if (digits.length === 0 || digits.some((digit) => digit === null || !/^\d$/.test(digit))) return null
  return Number(digits.join(''))
}

/**
 * Compensa la iluminación desigual (sombra del hueco, reflejo del vidrio, borde oscuro
 * del rodillo): estima el «fondo» claro con un máximo local (que borra los trazos finos
 * del dígito) suavizado, y divide la imagen por ese fondo. El papel queda blanco parejo
 * y los trazos oscuros se conservan.
 */
export function normalizeBackground(gray: Gray, radius = Math.max(3, Math.round(gray.height / 8))): Gray {
  const { width, height } = gray
  const maxRows = new Uint8ClampedArray(gray.data.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let m = 0
      for (let k = Math.max(0, x - radius); k <= Math.min(width - 1, x + radius); k++) m = Math.max(m, gray.data[y * width + k])
      maxRows[y * width + x] = m
    }
  }
  const background = new Uint8ClampedArray(gray.data.length)
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      let m = 0
      for (let k = Math.max(0, y - radius); k <= Math.min(height - 1, y + radius); k++) m = Math.max(m, maxRows[k * width + x])
      background[y * width + x] = m
    }
  }
  const smooth = boxBlur({ data: background, height, width }, radius)
  const data = new Uint8ClampedArray(gray.data.length)
  for (let i = 0; i < data.length; i++) data[i] = Math.min(255, Math.round((255 * gray.data[i]) / Math.max(1, smooth.data[i])))
  return { data, height, width }
}

/** Desenfoque de caja separable (rápido). */
export function boxBlur(gray: Gray, radius: number): Gray {
  const { width, height } = gray
  const tmp = new Float32Array(gray.data.length)
  for (let y = 0; y < height; y++) {
    let acc = 0
    let count = 0
    for (let x = -radius; x < width + radius; x++) {
      const add = x + radius
      if (add < width) { acc += gray.data[y * width + add]; count++ }
      const remove = x - radius - 1
      if (remove >= 0) { acc -= gray.data[y * width + remove]; count-- }
      if (x >= 0 && x < width) tmp[y * width + x] = acc / count
    }
  }
  const data = new Uint8ClampedArray(gray.data.length)
  for (let x = 0; x < width; x++) {
    let acc = 0
    let count = 0
    for (let y = -radius; y < height + radius; y++) {
      const add = y + radius
      if (add < height) { acc += tmp[add * width + x]; count++ }
      const remove = y - radius - 1
      if (remove >= 0) { acc -= tmp[remove * width + x]; count-- }
      if (y >= 0 && y < height) data[y * width + x] = acc / count
    }
  }
  return { data, height, width }
}

/**
 * Busca dónde está cada rodillo dentro del recuadro, en vez de dividirlo en partes
 * iguales (el lector nunca dibuja el recuadro exacto). Toma las manchas oscuras con
 * forma de dígito (altas, no muy anchas, que no son el borde del rodillo) y ajusta una
 * fila de `drums` posiciones equiespaciadas a esos centros.
 * Devuelve los centros (x) y el paso entre rodillos, o null si no hay suficiente evidencia.
 */
export function findDrumCenters(gray: Gray, drums: number): { centers: number[]; pitch: number } | null {
  const { width, height } = gray
  const mask = binarize(gray)
  const seen = new Uint8Array(mask.length)
  const blobs: Array<{ minX: number; maxX: number; minY: number; maxY: number; size: number }> = []
  const stack: number[] = []
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue
    let minX = width, maxX = 0, minY = height, maxY = 0, size = 0
    stack.push(start)
    seen[start] = 1
    while (stack.length) {
      const i = stack.pop()!
      const x = i % width
      const y = (i - x) / width
      size++
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      for (const n of [i - 1, i + 1, i - width, i + width]) {
        if (n < 0 || n >= mask.length || seen[n] || !mask[n]) continue
        if (Math.abs((n % width) - x) > 1) continue
        seen[n] = 1
        stack.push(n)
      }
    }
    blobs.push({ maxX, maxY, minX, minY, size })
  }
  const nominal = width / drums
  const digits = blobs.filter((b) => {
    const h = b.maxY - b.minY + 1
    const w = b.maxX - b.minX + 1
    const tocaArribaYAbajo = b.minY <= 1 && b.maxY >= height - 2
    return h >= height * 0.3 && h <= height * 0.97 && w <= nominal * 1.1 && w >= h * 0.12 && !tocaArribaYAbajo && b.size >= (h * w) * 0.12
  })
  if (digits.length < Math.min(3, drums)) return null
  // Une las manchas que se solapan en x (un dígito partido en dos).
  const columns = digits.map((b) => ({ a: b.minX, b: b.maxX })).sort((p, q) => p.a - q.a)
  const merged: Array<{ a: number; b: number }> = []
  for (const c of columns) {
    const last = merged.at(-1)
    if (last && c.a <= last.b + nominal * 0.1) last.b = Math.max(last.b, c.b)
    else merged.push({ ...c })
  }
  const found = merged.map((c) => (c.a + c.b) / 2)
  if (found.length < Math.min(3, drums)) return null
  // Paso: mediana de las distancias entre centros vecinos que parezcan de un rodillo.
  const gaps = found.slice(1).map((x, i) => x - found[i]).filter((g) => g > nominal * 0.45 && g < nominal * 1.6).sort((p, q) => p - q)
  const pitch = gaps.length ? gaps[Math.floor(gaps.length / 2)] : nominal
  // Ajuste de la fila: probar desplazamientos y quedarse con el que más centros explica.
  let best: { centers: number[]; score: number } | null = null
  for (const anchor of found) {
    for (let slot = 0; slot < drums; slot++) {
      const first = anchor - slot * pitch
      const centers = Array.from({ length: drums }, (_, k) => first + k * pitch)
      if (centers[0] < -pitch * 0.3 || centers[drums - 1] > width + pitch * 0.3) continue
      let score = 0
      for (const f of found) {
        const d = Math.min(...centers.map((c) => Math.abs(c - f)))
        if (d < pitch * 0.3) score += 1 - d / (pitch * 0.3)
      }
      if (!best || score > best.score) best = { centers, score }
    }
  }
  if (!best || best.score < Math.min(3, drums) * 0.6) return null
  return { centers: best.centers, pitch }
}
