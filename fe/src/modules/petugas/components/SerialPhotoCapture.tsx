import { useEffect, useState } from 'react'
import { compressPhoto } from '../../../app/ocr/photo'

type Props = {
  onPhoto: (photo: Blob | null) => void
}

/**
 * Foto del medidor al buscarlo o registrarlo: evidencia y foto de la primera lectura. La serie la
 * escribe el lector mirando el medidor.
 *
 * (Se probó leer la serie con el OCR en el navegador con fotos reales, 2026-12-05: de 2 fotos
 * derechas, una sin lectura y otra con un dígito EQUIVOCADO que pasaba todas las verificaciones
 * —«26 012630» por «26 012680»—. Una serie equivocada es peor que escribirla, así que no se ofrece.
 * Detalle y cómo retomarlo: HARNESS R15.)
 */
export function SerialPhotoCapture({ onPhoto }: Props) {
  const [preview, setPreview] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  async function takePhoto(file: File | undefined) {
    if (!file) return
    setError('')
    try {
      const compressed = await compressPhoto(file)
      setPreview(URL.createObjectURL(compressed.blob))
      onPhoto(compressed.blob)
    } catch (photoError) {
      setError(photoError instanceof Error ? photoError.message : 'No se pudo usar la foto.')
      onPhoto(null)
    }
  }

  return (
    <div className="meter-photo-capture">
      <label className="primary small" style={{ cursor: 'pointer', display: 'inline-block' }}>
        {preview ? 'Tomar otra foto' : 'Tomar foto del medidor'}
        <input accept="image/*" capture="environment" data-testid="serial-photo-input" onChange={(event) => { void takePhoto(event.target.files?.[0]); event.target.value = '' }} style={{ display: 'none' }} type="file" />
      </label>
      {preview && (
        <>
          <img alt="Foto del medidor" data-testid="serial-photo-preview" src={preview} style={{ borderRadius: 10, display: 'block', marginTop: 10, maxWidth: 360, width: '100%' }} />
          <p className="helper">Escriba abajo la serie que está impresa debajo de la fecha (ej.: <strong>2026.08.10</strong> / <strong>26 012680</strong>).</p>
        </>
      )}
      {error && <p className="error-panel">{error}</p>}
    </div>
  )
}
