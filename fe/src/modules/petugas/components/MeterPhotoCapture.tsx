import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { compressPhoto } from '../../../app/ocr/photo'
import { readMeter, type CropBox, type OcrResult } from '../../../app/ocr/meterOcr'
import { rotateImage } from '../../../app/ocr/rotate'

type Props = {
  drums: number
  onPhoto: (photo: Blob | null) => void
  onUseSuggestion: (value: number, confidence: number) => void
  previousMeter: number | null
}

const DEFAULT_BOX: CropBox = { height: 0.12, width: 0.5, x: 0.25, y: 0.44 }
const MIN_SIZE = 0.02

/**
 * Mandatory meter photo + offline OCR assistance. The reader frames ONLY the
 * black drums (integer m³) with the box; the OCR suggests a number; the
 * reader always confirms it.
 *
 * El medidor está en un hueco y se fotografía como se pueda: «Girar» da un cuarto de
 * vuelta y «Enderezar» corrige la inclinación, para que los números queden horizontales.
 * La foto que se guarda es la ORIGINAL (evidencia); el giro solo se usa para leer.
 */
export function MeterPhotoCapture({ drums, onPhoto, onUseSuggestion, previousMeter }: Props) {
  const [preview, setPreview] = useState<string | null>(null)
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null)
  const [box, setBox] = useState<CropBox>(DEFAULT_BOX)
  const [error, setError] = useState('')
  const [isReading, setIsReading] = useState(false)
  const [result, setResult] = useState<OcrResult | null>(null)
  const [quarter, setQuarter] = useState(0)        // cuartos de vuelta (en el sentido del reloj)
  const [tilt, setTilt] = useState(0)              // inclinación fina, grados
  const [rotatedState, setRotated] = useState<{ canvas: HTMLCanvasElement; degrees: number; url: string } | null>(null)
  const degrees = -(quarter * 90) - tilt
  // Solo vale la imagen girada que corresponde al giro actual (sin giro: la foto tal cual).
  const rotated = rotatedState && rotatedState.degrees === degrees && degrees % 360 !== 0 ? rotatedState : null
  const frameRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ mode: 'move' | 'resize'; startX: number; startY: number; start: CropBox } | null>(null)

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  // Imagen girada para encerrar y leer (se recalcula un instante después de mover la barra).
  useEffect(() => {
    if (!bitmap || degrees % 360 === 0) return
    const timer = window.setTimeout(() => {
      const canvas = rotateImage(bitmap, degrees)
      setRotated({ canvas, degrees, url: canvas.toDataURL('image/jpeg', 0.85) })
    }, 120)
    return () => window.clearTimeout(timer)
  }, [bitmap, degrees])

  async function takePhoto(file: File | undefined) {
    if (!file) return
    setError('')
    setResult(null)
    try {
      const compressed = await compressPhoto(file)
      setPreview(URL.createObjectURL(compressed.blob))
      setBitmap(compressed.bitmap)
      setQuarter(0)
      setTilt(0)
      onPhoto(compressed.blob)
    } catch (photoError) {
      setError(photoError instanceof Error ? photoError.message : 'No se pudo usar la foto.')
      onPhoto(null)
    }
  }

  function startDrag(event: ReactPointerEvent, mode: 'move' | 'resize') {
    event.preventDefault()
    event.stopPropagation()
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    dragRef.current = { mode, start: box, startX: event.clientX, startY: event.clientY }
  }

  function onDrag(event: ReactPointerEvent) {
    const drag = dragRef.current
    const frame = frameRef.current?.getBoundingClientRect()
    if (!drag || !frame) return
    const dx = (event.clientX - drag.startX) / frame.width
    const dy = (event.clientY - drag.startY) / frame.height
    const s = drag.start
    if (drag.mode === 'move') {
      setBox({ ...s, x: Math.min(Math.max(0, s.x + dx), 1 - s.width), y: Math.min(Math.max(0, s.y + dy), 1 - s.height) })
    } else {
      setBox({ ...s, height: Math.min(Math.max(MIN_SIZE, s.height + dy), 1 - s.y), width: Math.min(Math.max(MIN_SIZE, s.width + dx), 1 - s.x) })
    }
  }

  async function read() {
    if (!bitmap) return
    setIsReading(true)
    setError('')
    try {
      setResult(await readMeter(rotated?.canvas ?? bitmap, box, drums, previousMeter))
    } catch {
      setError('El lector automático no está disponible en este celular (se descarga la primera vez que hay conexión). Escriba el número.')
    } finally {
      setIsReading(false)
    }
  }

  const suggestion = result?.suggestion ?? null

  return (
    <div className="meter-photo-capture">
      <label className="primary small" style={{ cursor: 'pointer', display: 'inline-block' }}>
        {preview ? 'Tomar otra foto' : 'Tomar foto del medidor (obligatoria)'}
        <input accept="image/*" capture="environment" data-testid="meter-photo-input" onChange={(event) => { void takePhoto(event.target.files?.[0]); event.target.value = '' }} style={{ display: 'none' }} type="file" />
      </label>

      {preview && (
        <>
          <p className="helper">Si los números no quedan derechos, use <strong>Girar</strong> y <strong>Enderezar</strong>. Después mueva el recuadro para encerrar <strong>solo los {drums} números negros</strong> (m³). Ignore los rojos. Use la esquina verde para cambiar el tamaño.</p>
          <div className="meter-rotate">
            <button className="ghost small" data-testid="meter-rotate" onClick={() => { setQuarter((q) => (q + 1) % 4); setResult(null) }} type="button">Girar ⟳</button>
            <label>
              Enderezar
              <input aria-label="Enderezar la foto" data-testid="meter-tilt" max={45} min={-45} onChange={(event) => { setTilt(Number(event.target.value)); setResult(null) }} step={1} type="range" value={tilt} />
              <span>{tilt > 0 ? `+${tilt}` : tilt}°</span>
            </label>
          </div>
          <div
            onPointerCancel={() => { dragRef.current = null }}
            onPointerMove={onDrag}
            onPointerUp={() => { dragRef.current = null }}
            ref={frameRef}
            style={{ maxWidth: 520, overflow: 'hidden', position: 'relative', touchAction: 'none', userSelect: 'none' }}
          >
            <img alt="Foto del medidor" src={rotated?.url ?? preview} style={{ display: 'block', width: '100%' }} />
            <div
              aria-label="Recuadro de los números negros"
              data-testid="meter-crop-box"
              onPointerDown={(event) => startDrag(event, 'move')}
              style={{ border: '2px solid #22c55e', boxShadow: '0 0 0 9999px rgba(0,0,0,0.35)', cursor: 'move', height: `${box.height * 100}%`, left: `${box.x * 100}%`, position: 'absolute', top: `${box.y * 100}%`, width: `${box.width * 100}%` }}
            >
              {Array.from({ length: drums - 1 }, (_, i) => (
                <span key={i} style={{ borderLeft: '1px dashed rgba(34,197,94,0.9)', bottom: 0, left: `${((i + 1) / drums) * 100}%`, position: 'absolute', top: 0 }} />
              ))}
              <span
                aria-label="Cambiar tamaño"
                onPointerDown={(event) => startDrag(event, 'resize')}
                style={{ background: '#22c55e', border: '2px solid #fff', borderRadius: '50%', bottom: -12, cursor: 'nwse-resize', height: 22, position: 'absolute', right: -12, width: 22 }}
              />
            </div>
          </div>
          <button className="ghost small" disabled={isReading} onClick={() => void read()} type="button">{isReading ? 'Leyendo la foto...' : 'Leer número de la foto'}</button>
        </>
      )}

      {result && (
        <div className="setting-card-note" data-testid="meter-ocr-result" role="status">
          {suggestion ? (
            <>
              <p>
                Sugerencia: <strong style={{ letterSpacing: '0.2em' }}>
                  {suggestion.digits.map((digit, index) => (
                    <span key={index} style={suggestion.doubtful.includes(index) ? { background: '#fef3c7', color: '#b45309' } : undefined}>{digit}</span>
                  ))}
                </strong> = <strong>{suggestion.value} m³</strong>
              </p>
              {suggestion.doubtful.length > 0 && <p>Los números resaltados son dudosos (rodillo a medio girar o borroso): verifíquelos en el medidor.</p>}
              <button className="primary small" onClick={() => onUseSuggestion(suggestion.value, suggestion.confidence)} type="button">Usar {suggestion.value} m³</button>
            </>
          ) : (
            <p>No se pudo leer con seguridad. Ajuste el recuadro o escriba el número a mano.</p>
          )}
          <small className="muted">Lectura automática en {Math.round(result.elapsedMs / 100) / 10} s. Verifique siempre con el medidor.</small>
        </div>
      )}

      {error && <p className="error-panel">{error}</p>}
    </div>
  )
}
