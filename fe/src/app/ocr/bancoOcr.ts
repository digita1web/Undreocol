/**
 * Banco de prueba del OCR en un navegador real (scripts/banco_ocr.mjs). Usa el MISMO
 * código que el celular: rotateImage + readMeter. Solo desarrollo (banco-ocr.html).
 */
import { readMeter } from './meterOcr'
import { rotateImage } from './rotate'

declare global {
  interface Window {
    bancoLeer: (dataUrl: string, grados: number, caja: [number, number, number, number], rodillos: number, anterior: number | null) => Promise<unknown>
    bancoListo: boolean
  }
}

window.bancoLeer = async (dataUrl, grados, caja, rodillos, anterior) => {
  const imagen = new Image()
  imagen.src = dataUrl
  await imagen.decode()
  const girada = rotateImage(imagen, grados)
  const [x0, y0, x1, y1] = caja
  const box = { height: (y1 - y0) / girada.height, width: (x1 - x0) / girada.width, x: x0 / girada.width, y: y0 / girada.height }
  return readMeter(girada, box, rodillos, anterior)
}
window.bancoListo = true

/** Depuración: las celdas tal como las recibe el OCR. */
;(window as unknown as { bancoCeldas: unknown }).bancoCeldas = async (dataUrl: string, grados: number, caja: [number, number, number, number], rodillos: number) => {
  const { grayToCanvas, prepareCells } = await import('./meterOcr')
  const { prepareDrumCell } = await import('./meterImage')
  const imagen = new Image()
  imagen.src = dataUrl
  await imagen.decode()
  const girada = rotateImage(imagen, grados)
  const [x0, y0, x1, y1] = caja
  const box = { height: (y1 - y0) / girada.height, width: (x1 - x0) / girada.width, x: x0 / girada.width, y: y0 / girada.height }
  return prepareCells(girada, box, rodillos).flatMap((c) => [grayToCanvas(c).toDataURL(), grayToCanvas(prepareDrumCell(c, 0)).toDataURL()])
}

/** Genera las plantillas 0–9 desde tipografías (scripts/generar_plantillas_ocr.mjs). */
;(window as unknown as { bancoPlantillas: unknown }).bancoPlantillas = async (fuentes: Array<{ nombre: string; base64: string }>) => {
  const { extractGlyph } = await import('./digitTemplates')
  const { toGray } = await import('./meterImage')
  const salida: Array<{ digit: string; font: string; data: number[] }> = []
  for (const f of fuentes) {
    const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))
    const face = new FontFace(f.nombre, bytes.buffer)
    await face.load()
    document.fonts.add(face)
    for (let d = 0; d <= 9; d++) {
      const c = document.createElement('canvas')
      c.width = 70
      c.height = 96
      const ctx = c.getContext('2d', { willReadFrequently: true })!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, 70, 96)
      ctx.fillStyle = '#000'
      ctx.font = `64px "${f.nombre}"`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.filter = 'blur(1px)'   // como una foto: bordes suaves
      ctx.fillText(String(d), 35, 50)
      const g = extractGlyph(toGray(ctx.getImageData(0, 0, 70, 96).data, 70, 96))
      if (!g) continue
      let max = 0
      for (const v of g) max = Math.max(max, Math.abs(v))
      salida.push({ data: Array.from(g, (v) => Math.round((v / max) * 127)), digit: String(d), font: f.nombre })
    }
  }
  return salida
}

/** Banco: lectura por plantillas sola (para comparar con Tesseract). */
;(window as unknown as { bancoPlantillasLeer: unknown }).bancoPlantillasLeer = async (dataUrl: string, grados: number, caja: [number, number, number, number], rodillos: number) => {
  const { prepareCells } = await import('./meterOcr')
  const { extractGlyph, matchGlyph, templateConfidence } = await import('./digitTemplates')
  const { DIGIT_TEMPLATES } = await import('./digitTemplateData')
  const imagen = new Image()
  imagen.src = dataUrl
  await imagen.decode()
  const girada = rotateImage(imagen, grados)
  const [x0, y0, x1, y1] = caja
  const box = { height: (y1 - y0) / girada.height, width: (x1 - x0) / girada.width, x: x0 / girada.width, y: y0 / girada.height }
  return prepareCells(girada, box, rodillos).map((cell) => {
    const g = extractGlyph(cell)
    if (!g) return { confidence: 0, digit: null, score: 0, margin: 0 }
    const m = matchGlyph(g, DIGIT_TEMPLATES())
    return { confidence: templateConfidence(m.score, m.margin), digit: m.digit, glyph: Array.from(g), margin: Math.round(m.margin * 100) / 100, score: Math.round(m.score * 100) / 100 }
  })
}
