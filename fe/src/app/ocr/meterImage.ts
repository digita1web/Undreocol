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
    if (drum.digit !== null) {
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
  return { confidence, digits, doubtful, value: Number(digits.join('')) }
}

/**
 * Turns the per-drum digits into the billable reading (integer m³):
 * "00012" -> 12. Returns null if any drum could not be read.
 */
export function drumsToReading(digits: Array<string | null>): number | null {
  if (digits.length === 0 || digits.some((digit) => digit === null || !/^\d$/.test(digit))) return null
  return Number(digits.join(''))
}
