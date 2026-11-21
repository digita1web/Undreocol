/**
 * Meter photo: compressed on the phone before storing/sending, so a month of
 * readings stays small (target ~100-200 KB per photo) and uploads are fast on
 * the office Wi-Fi. EXIF orientation is applied (phone photos are often
 * stored rotated).
 */

export const PHOTO_MAX_SIDE = 1600
export const PHOTO_QUALITY = 0.72

export type CompressedPhoto = { bitmap: ImageBitmap; blob: Blob; height: number; width: number }

export async function compressPhoto(file: Blob): Promise<CompressedPhoto> {
  if (!file.type.startsWith('image/')) throw new Error('El archivo no es una imagen.')
  let source: ImageBitmap
  try {
    source = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('No se pudo leer la foto. Tómela de nuevo.')
  }

  const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(source.width, source.height))
  const width = Math.round(source.width * scale)
  const height = Math.round(source.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, 0, 0, width, height)
  source.close()

  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('No se pudo comprimir la foto.'))), 'image/jpeg', PHOTO_QUALITY))
  if (width < 320 || height < 240) throw new Error('La foto es muy pequeña; tómela de nuevo más cerca.')

  return { bitmap: await createImageBitmap(blob), blob, height, width }
}
