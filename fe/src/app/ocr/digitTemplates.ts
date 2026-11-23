import { binarize, type Gray } from './meterImage'

/**
 * Lector de dígitos por comparación de formas (sin red, sin dependencias).
 *
 * Los rodillos usan una tipografía simple y siempre igual, así que comparar la forma del
 * dígito con plantillas de 0–9 es más confiable que un OCR general. Las plantillas se
 * generaron UNA vez desde tipografías libres (DejaVu: licencia Bitstream Vera; Liberation:
 * OFL) con `node scripts/generar_plantillas_ocr.mjs` y viven en digitTemplateData.ts, así
 * el resultado no depende de las tipografías de cada celular.
 */

export const GLYPH_W = 16
export const GLYPH_H = 26

/**
 * Recorta el dígito de una celda (gris con iluminación compensada) y lo devuelve como
 * vector normalizado (media 0, norma 1) de GLYPH_W × GLYPH_H. null si la celda no tiene
 * nada con forma de dígito (vacía, o un rodillo a medio girar sin dígito central).
 */
export function extractGlyph(gray: Gray): Float32Array | null {
  const { width, height } = gray
  const mask = binarize(gray)
  const seen = new Uint8Array(mask.length)
  type Blob = { minX: number; maxX: number; minY: number; maxY: number; size: number; central: number }
  const blobs: Blob[] = []
  const stack: number[] = []
  const bandLeft = width * 0.25
  const bandRight = width * 0.75
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue
    const b: Blob = { central: 0, maxX: 0, maxY: 0, minX: width, minY: height, size: 0 }
    stack.push(start)
    seen[start] = 1
    while (stack.length) {
      const i = stack.pop()!
      const x = i % width
      const y = (i - x) / width
      b.size++
      if (x >= bandLeft && x <= bandRight && y > height * 0.15 && y < height * 0.85) b.central++
      if (x < b.minX) b.minX = x
      if (x > b.maxX) b.maxX = x
      if (y < b.minY) b.minY = y
      if (y > b.maxY) b.maxY = y
      for (const n of [i - 1, i + 1, i - width, i + width]) {
        if (n < 0 || n >= mask.length || seen[n] || !mask[n]) continue
        if (Math.abs((n % width) - x) > 1) continue
        seen[n] = 1
        stack.push(n)
      }
    }
    blobs.push(b)
  }
  const isFrame = (b: Blob) => {
    const w = b.maxX - b.minX + 1
    const h = b.maxY - b.minY + 1
    const flat = h < height * 0.12 && w > width * 0.5                       // borde de arriba/abajo del rodillo
    const sideBar = w < width * 0.18 && (b.minX <= 1 || b.maxX >= width - 2) // borde lateral (sombra)
    return flat || sideBar
  }
  const candidates = blobs.filter((b) => !isFrame(b) && b.central > 0)
  if (!candidates.length) return null
  const core = candidates.reduce((p, q) => (q.central > p.central ? q : p))
  const coreH = core.maxY - core.minY + 1
  if (coreH < height * 0.28) return null
  // Partes del mismo dígito (un «0» partido por un reflejo): se solapan en x con el núcleo.
  let { maxX, maxY, minX, minY } = core
  for (const b of candidates) {
    if (b === core || b.size < core.size * 0.05) continue
    const overlap = Math.min(b.maxX, core.maxX) - Math.max(b.minX, core.minX)
    if (overlap > (b.maxX - b.minX + 1) * 0.5 && b.minY >= minY - height * 0.25 && b.maxY <= maxY + height * 0.25) {
      minX = Math.min(minX, b.minX); maxX = Math.max(maxX, b.maxX); minY = Math.min(minY, b.minY); maxY = Math.max(maxY, b.maxY)
    }
  }
  const bw = maxX - minX + 1
  const bh = maxY - minY + 1
  if (bh < height * 0.3 || bh > height * 0.98) return null
  // El «1» es angosto: se centra en una caja de proporción de dígito normal.
  const targetW = Math.max(bw, Math.round(bh * 0.55))
  const offsetX = minX - Math.floor((targetW - bw) / 2)
  // Muestreo por área a GLYPH_W × GLYPH_H del recorte EN GRIS (conserva el trazo fino).
  const out = new Float32Array(GLYPH_W * GLYPH_H)
  for (let gy = 0; gy < GLYPH_H; gy++) {
    for (let gx = 0; gx < GLYPH_W; gx++) {
      const x0 = offsetX + (gx * targetW) / GLYPH_W
      const x1 = offsetX + ((gx + 1) * targetW) / GLYPH_W
      const y0 = minY + (gy * bh) / GLYPH_H
      const y1 = minY + ((gy + 1) * bh) / GLYPH_H
      let acc = 0
      let n = 0
      for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
        for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
          const inside = x >= minX && x <= maxX && y >= minY && y <= maxY && x >= 0 && x < width && y >= 0 && y < height
          acc += inside ? 255 - gray.data[y * width + x] : 0 // tinta = valor alto
          n++
        }
      }
      out[gy * GLYPH_W + gx] = n ? acc / n : 0
    }
  }
  return normalizeVector(out)
}

export function normalizeVector(v: Float32Array): Float32Array {
  let mean = 0
  for (const x of v) mean += x
  mean /= v.length
  let norm = 0
  for (let i = 0; i < v.length; i++) { v[i] -= mean; norm += v[i] * v[i] }
  norm = Math.sqrt(norm) || 1
  for (let i = 0; i < v.length; i++) v[i] /= norm
  return v
}

export type DigitTemplate = { digit: string; vector: Float32Array }

/** Mejor dígito por correlación (−1…1) y el margen sobre el segundo dígito distinto. */
export function matchGlyph(glyph: Float32Array, templates: DigitTemplate[]): { digit: string; score: number; margin: number } {
  const best = new Map<string, number>()
  for (const t of templates) {
    let s = 0
    for (let i = 0; i < glyph.length; i++) s += glyph[i] * t.vector[i]
    if (s > (best.get(t.digit) ?? -2)) best.set(t.digit, s)
  }
  const ranked = [...best.entries()].sort((a, b) => b[1] - a[1])
  return { digit: ranked[0][0], margin: ranked[0][1] - (ranked[1]?.[1] ?? -1), score: ranked[0][1] }
}

/** Correlación y margen → confianza 0–100 (calibrada con el banco de fotos reales). */
export function templateConfidence(score: number, margin: number): number {
  const bySimilarity = Math.max(0, Math.min(1, (score - 0.55) / 0.3))
  const byMargin = Math.max(0, Math.min(1, margin / 0.12))
  return Math.round(100 * bySimilarity * byMargin)
}
