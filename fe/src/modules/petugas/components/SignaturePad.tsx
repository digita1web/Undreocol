import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

export type SignaturePadHandle = {
  clear: () => void
  isEmpty: () => boolean
  /** PNG de la firma, o null si está en blanco. */
  toBlob: () => Promise<Blob | null>
}

/**
 * Recuadro para firmar con el dedo. Un trazo mínimo es obligatorio para que no se
 * guarde una firma en blanco por un toque accidental. Pointer Events: funciona
 * igual con dedo, lápiz y mouse; `touch-action: none` evita que la pantalla se desplace.
 */
export const SignaturePad = forwardRef<SignaturePadHandle, { onChange?: (hasInk: boolean) => void }>(function SignaturePad({ onChange }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const length = useRef(0)
  const [hasInk, setHasInk] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    const rect = canvas.getBoundingClientRect()
    canvas.width = Math.round(rect.width * ratio)
    canvas.height = Math.round(rect.height * ratio)
    const context = canvas.getContext('2d')!
    context.scale(ratio, ratio)
    context.lineWidth = 2.5
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.strokeStyle = '#111827'
  }, [])

  function point(event: ReactPointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  function start(event: ReactPointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId)
    drawing.current = true
    const { x, y } = point(event)
    const context = event.currentTarget.getContext('2d')!
    context.beginPath()
    context.moveTo(x, y)
    context.lineTo(x + 0.01, y + 0.01)
    context.stroke()
  }

  function move(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return
    const { x, y } = point(event)
    const context = event.currentTarget.getContext('2d')!
    context.lineTo(x, y)
    context.stroke()
    length.current += 1
    if (length.current === 8 && !hasInk) { setHasInk(true); onChange?.(true) }
  }

  function end() { drawing.current = false }

  function clear() {
    const canvas = canvasRef.current
    if (!canvas) return
    const context = canvas.getContext('2d')!
    context.save()
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.restore()
    length.current = 0
    setHasInk(false)
    onChange?.(false)
  }

  useImperativeHandle(ref, () => ({
    clear,
    isEmpty: () => length.current < 8,
    toBlob: () => new Promise((resolve) => {
      const canvas = canvasRef.current
      if (!canvas || length.current < 8) return resolve(null)
      // Fondo blanco: un PNG transparente se vería negro en algunos visores.
      const flat = document.createElement('canvas')
      flat.width = canvas.width
      flat.height = canvas.height
      const context = flat.getContext('2d')!
      context.fillStyle = '#fff'
      context.fillRect(0, 0, flat.width, flat.height)
      context.drawImage(canvas, 0, 0)
      flat.toBlob((blob) => resolve(blob), 'image/png')
    }),
  }))

  return (
    <div className="signature-pad">
      <canvas
        aria-label="Espacio para la firma del suscriptor"
        onPointerCancel={end}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        ref={canvasRef}
      />
      {!hasInk && <span className="signature-hint">Firme aquí con el dedo</span>}
      <button className="ghost" disabled={!hasInk} onClick={clear} type="button">Borrar firma</button>
    </div>
  )
})
