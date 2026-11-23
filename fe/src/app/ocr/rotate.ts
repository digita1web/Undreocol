/**
 * Gira una imagen (grados, positivo = en contra de las agujas del reloj, como PIL) y
 * agranda el lienzo para que no se corte nada. La usa la pantalla de la foto («Girar»,
 * «Enderezar») y el banco de prueba del OCR.
 */
export function rotateImage(source: CanvasImageSource & { height: number | SVGAnimatedLength; width: number | SVGAnimatedLength }, degrees: number): HTMLCanvasElement {
  const width = 'naturalWidth' in source ? (source as HTMLImageElement).naturalWidth : Number(source.width)
  const height = 'naturalHeight' in source ? (source as HTMLImageElement).naturalHeight : Number(source.height)
  const radians = (-degrees * Math.PI) / 180 // canvas gira en el sentido de las agujas del reloj
  const cos = Math.abs(Math.cos(radians))
  const sin = Math.abs(Math.sin(radians))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * cos + height * sin)
  canvas.height = Math.round(width * sin + height * cos)
  const context = canvas.getContext('2d')!
  context.fillStyle = '#000'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingQuality = 'high'
  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate(radians)
  context.drawImage(source, -width / 2, -height / 2)
  return canvas
}
