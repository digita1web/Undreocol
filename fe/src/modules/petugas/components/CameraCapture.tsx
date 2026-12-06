import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { compressPhoto } from '../../../app/ocr/photo'
import { evaluar, LADO, medir, type Encuadre } from '../../../app/camera/encuadre'

type Props = {
  onPhoto: (photo: Blob | null) => void
}

type Linterna = { encendida: boolean; disponible: boolean }

const CLAVE_AUTO = 'undreocol.camara.auto'
const PASO_MS = 250
const VERDE_PARA_DISPARAR = 4 // ~1 segundo seguido en verde
const COLOR = { amarillo: '#facc15', rojo: '#ef4444', verde: '#22c55e' } as const
const INICIAL: Encuadre = { mensaje: 'Centre el medidor en el círculo', nivel: 'rojo' }

function leerAuto() {
  try { return localStorage.getItem(CLAVE_AUTO) !== 'no' } catch { return true }
}

/**
 * Foto del medidor, pensada para el campo:
 *  - Botón grande. Abre la cámara DENTRO de la app con una guía encima (círculo para centrar el
 *    medidor y recuadro donde queda la serie), linterna si el celular la tiene y disparador grande.
 *  - Respaldo automático: si el celular no deja usar la cámara en la app (permiso negado, conexión
 *    sin https, navegador viejo) se abre la cámara normal del celular. También «Elegir de la galería».
 *  - Después: vista previa con «Repetir foto». La foto se comprime igual que la de las lecturas.
 */
export function CameraCapture({ onPhoto }: Props) {
  const [preview, setPreview] = useState<string | null>(null)
  const [abierta, setAbierta] = useState(false)
  const [error, setError] = useState('')
  const [linterna, setLinterna] = useState<Linterna>({ disponible: false, encendida: false })
  const [disparando, setDisparando] = useState(false)
  const [encuadre, setEncuadre] = useState<Encuadre>(INICIAL)
  const [auto, setAuto] = useState(leerAuto)
  const [verdes, setVerdes] = useState(0)
  const [pantalla, setPantalla] = useState({ alto: 800, ancho: 400 })
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const camaraNativa = useRef<HTMLInputElement>(null)
  const galeria = useRef<HTMLInputElement>(null)

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  useEffect(() => () => { streamRef.current?.getTracks().forEach((track) => track.stop()) }, [])
  // El <video> recién existe cuando el visor ya está en pantalla: ahí se le conecta la cámara.
  useEffect(() => {
    const video = videoRef.current
    if (!abierta || !video || !streamRef.current) return
    video.srcObject = streamRef.current
    void video.play().catch(() => undefined)
  }, [abierta])

  // La guía se dibuja con las medidas reales de la pantalla (vertical u horizontal).
  useEffect(() => {
    if (!abierta) return
    const medirPantalla = () => setPantalla({ alto: window.innerHeight, ancho: window.innerWidth })
    medirPantalla()
    window.addEventListener('resize', medirPantalla)
    return () => window.removeEventListener('resize', medirPantalla)
  }, [abierta])

  // Semáforo: cada 250 ms mira el círculo guía y dice si la foto va a salir bien.
  const dispararRef = useRef<() => void>(() => undefined)
  const autoRef = useRef(auto)
  autoRef.current = auto
  useEffect(() => {
    if (!abierta) return
    const lienzo = document.createElement('canvas')
    lienzo.width = LADO
    lienzo.height = LADO
    const ctx = lienzo.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    let anterior: Float32Array | null = null
    let seguidos = 0
    let ultimo = ''
    const id = window.setInterval(() => {
      const video = videoRef.current
      if (!video || !video.videoWidth || video.readyState < 2) return
      const recorte = recorteGuia(video)
      ctx.drawImage(video, recorte.x, recorte.y, recorte.lado, recorte.lado, 0, 0, LADO, LADO)
      const { luminancia, medidas } = medir(ctx.getImageData(0, 0, LADO, LADO).data, anterior)
      anterior = luminancia
      const resultado = evaluar(medidas)
      if (resultado.nivel + resultado.mensaje !== ultimo) { ultimo = resultado.nivel + resultado.mensaje; setEncuadre(resultado) }
      seguidos = resultado.nivel === 'verde' ? seguidos + 1 : 0
      setVerdes(Math.min(seguidos, VERDE_PARA_DISPARAR))
      if (autoRef.current && seguidos >= VERDE_PARA_DISPARAR) {
        seguidos = 0
        dispararRef.current()
      }
    }, PASO_MS)
    return () => { window.clearInterval(id); setEncuadre(INICIAL); setVerdes(0) }
  }, [abierta])

  function detener() {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
  }

  async function usarArchivo(archivo: Blob | undefined) {
    if (!archivo) return
    setError('')
    try {
      const comprimida = await compressPhoto(archivo)
      setPreview(URL.createObjectURL(comprimida.blob))
      onPhoto(comprimida.blob)
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'No se pudo usar la foto.')
      onPhoto(null)
    }
  }

  async function abrirCamara() {
    setError('')
    const puede = typeof window !== 'undefined' && window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia)
    if (!puede) { camaraNativa.current?.click(); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, height: { ideal: 1440 }, width: { ideal: 1920 } } })
      streamRef.current = stream
      setAbierta(true)
      const pista = stream.getVideoTracks()[0]
      const capacidades = (pista.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean }
      setLinterna({ disponible: Boolean(capacidades.torch), encendida: false })
    } catch {
      // Permiso negado o sin cámara: la cámara normal del celular.
      detener()
      setAbierta(false)
      camaraNativa.current?.click()
    }
  }

  async function alternarLinterna() {
    const pista = streamRef.current?.getVideoTracks()[0]
    if (!pista) return
    try {
      await pista.applyConstraints({ advanced: [{ torch: !linterna.encendida } as MediaTrackConstraintSet] })
      setLinterna((l) => ({ ...l, encendida: !l.encendida }))
    } catch {
      setLinterna({ disponible: false, encendida: false })
    }
  }

  function cambiarAuto() {
    const nuevo = !auto
    setAuto(nuevo)
    try { localStorage.setItem(CLAVE_AUTO, nuevo ? 'si' : 'no') } catch { /* sin almacenamiento: solo esta vez */ }
  }

  function cerrar() {
    detener()
    setAbierta(false)
    setLinterna({ disponible: false, encendida: false })
  }

  const disparandoRef = useRef(false)
  dispararRef.current = () => { void disparar() }

  async function disparar() {
    const video = videoRef.current
    if (!video || !video.videoWidth || disparandoRef.current) return
    disparandoRef.current = true
    setDisparando(true)
    try { navigator.vibrate?.(80) } catch { /* sin vibración */ }
    const lienzo = document.createElement('canvas')
    lienzo.width = video.videoWidth
    lienzo.height = video.videoHeight
    lienzo.getContext('2d')!.drawImage(video, 0, 0)
    const blob = await new Promise<Blob | null>((resolve) => lienzo.toBlob(resolve, 'image/jpeg', 0.92))
    cerrar()
    setDisparando(false)
    disparandoRef.current = false
    if (blob) await usarArchivo(blob)
  }

  return (
    <div className="camera-capture">
      {/* Respaldos: cámara normal del celular y galería. */}
      <input accept="image/*" capture="environment" data-testid="serial-photo-input" hidden onChange={(e) => { void usarArchivo(e.target.files?.[0]); e.target.value = '' }} ref={camaraNativa} type="file" />
      <input accept="image/*" hidden onChange={(e) => { void usarArchivo(e.target.files?.[0]); e.target.value = '' }} ref={galeria} type="file" />

      {!preview ? (
        <button className="camera-big-button" data-testid="camera-open" onClick={() => void abrirCamara()} type="button">
          <span aria-hidden="true" className="camera-big-icon">📷</span>
          <strong>Tomar foto del medidor</strong>
          <small>De frente, con la tapa abierta y el vidrio limpio</small>
        </button>
      ) : (
        <div className="camera-preview">
          <img alt="Foto del medidor" data-testid="serial-photo-preview" src={preview} />
          <div className="camera-preview-actions">
            <button className="ghost small" onClick={() => void abrirCamara()} type="button">🔄 Repetir foto</button>
            <span className="camera-ok">✔ Foto lista</span>
          </div>
        </div>
      )}
      <button className="link camera-gallery" onClick={() => galeria.current?.click()} type="button">o elegir una foto de la galería</button>
      {error && <p className="error-panel">{error}</p>}

      {/* En la raíz de la página: dentro de un panel con animación, «fixed» no ocuparía la pantalla. */}
      {abierta && createPortal(
        <div aria-label="Cámara" aria-modal="true" className="camera-viewer" role="dialog">
          <video autoPlay muted playsInline ref={videoRef} />
          {(() => {
            const { cx, cy, r } = geometriaGuia(pantalla.ancho, pantalla.alto)
            return (
              <svg aria-hidden="true" className="camera-guide" viewBox={`0 0 ${pantalla.ancho} ${pantalla.alto}`}>
                <defs>
                  <mask id="camara-hueco">
                    <rect fill="#fff" height={pantalla.alto} width={pantalla.ancho} />
                    <circle cx={cx} cy={cy} fill="#000" r={r} />
                  </mask>
                </defs>
                <rect fill="rgba(0,0,0,0.45)" height={pantalla.alto} mask="url(#camara-hueco)" width={pantalla.ancho} />
                <circle className="camera-aro" cx={cx} cy={cy} fill="none" r={r} stroke={COLOR[encuadre.nivel]} strokeDasharray={encuadre.nivel === 'verde' ? undefined : `${r * 0.07} ${r * 0.05}`} strokeWidth={encuadre.nivel === 'verde' ? 6 : 4} />
                {auto && encuadre.nivel === 'verde' && (
                  // Se llena mientras cuenta el segundo antes de la foto automática.
                  <circle cx={cx} cy={cy} fill="none" pathLength="100" r={r + 10} stroke="#fff" strokeDasharray={`${(verdes / VERDE_PARA_DISPARAR) * 100} 100`} strokeLinecap="round" strokeWidth="5" transform={`rotate(-90 ${cx} ${cy})`} />
                )}
                <rect fill="none" height={r * 0.27} rx={r * 0.04} stroke="#f59e0b" strokeWidth="3" width={r * 0.67} x={cx} y={cy + r * 0.33} />
                <text fill="#f59e0b" fontSize={Math.max(12, r * 0.1)} fontWeight="700" x={cx} y={cy + r * 0.73}>serie aquí</text>
              </svg>
            )
          })()}
          <p className="camera-tip">Centre el medidor en el círculo. La serie debe quedar en el recuadro naranja.</p>
          <div aria-live="polite" className={`camera-semaforo ${encuadre.nivel}`} data-nivel={encuadre.nivel} data-testid="camera-semaforo">
            <span aria-hidden="true" className="camera-semaforo-luz" />
            {encuadre.nivel === 'verde' && !auto ? '¡Listo! Pulse el botón' : encuadre.mensaje}
          </div>
          <label className="camera-auto">
            <input checked={auto} data-testid="camera-auto" onChange={cambiarAuto} type="checkbox" />
            Foto automática en verde
          </label>
          <div className="camera-controls">
            <button className="camera-round" onClick={cerrar} type="button">✕<span>Cerrar</span></button>
            <button aria-label="Tomar foto" className={`camera-shutter${encuadre.nivel === 'verde' ? ' listo' : ''}`} data-testid="camera-shutter" disabled={disparando} onClick={() => void disparar()} type="button" />
            {linterna.disponible
              ? <button className={`camera-round${linterna.encendida ? ' activo' : ''}`} onClick={() => void alternarLinterna()} type="button">🔦<span>Linterna</span></button>
              : <span className="camera-round vacio" />}
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

/**
 * Parte del video que queda dentro del círculo guía. El video llena la pantalla («cover»),
 * así que se deshace esa escala para llegar a los píxeles reales.
 */
function recorteGuia(video: HTMLVideoElement) {
  const ancho = video.clientWidth || video.videoWidth
  const alto = video.clientHeight || video.videoHeight
  const { cx: centroX, cy: centroY, r: radio } = geometriaGuia(ancho, alto)
  const v = Math.max(ancho / video.videoWidth, alto / video.videoHeight) // video con «cover»
  const offX = (ancho - video.videoWidth * v) / 2
  const offY = (alto - video.videoHeight * v) / 2
  const lado = Math.max(8, Math.min((2 * radio) / v, video.videoWidth, video.videoHeight))
  const x = Math.min(Math.max(0, (centroX - radio - offX) / v), video.videoWidth - lado)
  const y = Math.min(Math.max(0, (centroY - radio - offY) / v), video.videoHeight - lado)
  return { lado, x, y }
}

/** Círculo guía: centrado, un poco arriba, y que siempre quepa en la pantalla. */
function geometriaGuia(ancho: number, alto: number) {
  return { cx: ancho / 2, cy: alto * 0.44, r: Math.min(ancho * 0.42, alto * 0.3) }
}
