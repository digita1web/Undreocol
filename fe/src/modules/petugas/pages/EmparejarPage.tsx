import { useEffect, useRef, useState } from 'react'
import { BrandName, BrandSymbol } from '../../../components/BrandMark'
import { pairWithCode, type AuthSession } from '../../../app/services/authService'
import { guardarServidor, leerQrEmparejamiento, olvidarServidor, pluginConfianza, type DatosEmparejamiento } from '../../../app/native/servidor'

type Props = { onListo: (sesion: AuthSession) => void }

/**
 * Primera conexión del APK del lector: se escanea el QR que el administrador genera en
 * «Lectores → Conectar celular». El QR trae la dirección del PC, la huella de su certificado
 * y un código de un solo uso. La app confía SOLO en un certificado con esa huella.
 */
export function EmparejarPage({ onListo }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const [camara, setCamara] = useState(true)
  const [pegado, setPegado] = useState('')
  const [estado, setEstado] = useState('')
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const gastado = useRef(false)

  async function emparejar(datos: DatosEmparejamiento) {
    if (gastado.current) return
    gastado.current = true
    setOcupado(true)
    setError('')
    try {
      const confianza = pluginConfianza()
      if (datos.huella === null) {
        // Dirección pública (…undreocol.com) con certificado público: el celular confía en él como en
        // cualquier sitio. Se SUELTA cualquier CA de oficina fijada antes; si no, se rechazaría este certificado.
        setEstado('Conectando con el acueducto…')
        await confianza?.olvidar()
      } else {
        if (!confianza) throw new Error('Esta versión de la app no puede guardar el certificado. Instale la app nueva desde el PC de la oficina.')
        setEstado('Comprobando el certificado del PC de la oficina…')
        await confianza.emparejar({ huella: datos.huella, url: datos.url })
      }
      guardarServidor(datos.url)
      setEstado('Entrando…')
      onListo(await pairWithCode(datos.codigo))
    } catch (causa) {
      olvidarServidor()
      await pluginConfianza()?.olvidar().catch(() => undefined)
      gastado.current = false
      setEstado('')
      setError(causa instanceof Error ? causa.message : 'No se pudo conectar.')
    } finally {
      setOcupado(false)
    }
  }

  function usarTexto(texto: string) {
    const datos = leerQrEmparejamiento(texto)
    if (!datos) { setError('Ese no es un código de UndreoCol. Pídale al administrador que genere uno nuevo.'); return }
    void emparejar(datos)
  }

  useEffect(() => {
    if (!camara) return undefined
    let parar: (() => void) | undefined
    let activo = true
    void (async () => {
      try {
        const { BrowserQRCodeReader } = await import('@zxing/browser')
        const lector = new BrowserQRCodeReader()
        const controles = await lector.decodeFromVideoDevice(undefined, video.current ?? undefined, (resultado) => {
          if (resultado && !gastado.current) usarTexto(resultado.getText())
        })
        if (!activo) controles.stop()
        else parar = () => controles.stop()
      } catch {
        if (activo) { setCamara(false); setError('No se pudo abrir la cámara. Permita el uso de la cámara o pegue el texto del código.') }
      }
    })()
    return () => { activo = false; parar?.() }
    // usarTexto solo usa refs y setters estables: no debe reiniciar la cámara.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camara])

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--page)] px-4 py-10 font-sans">
      <section className="login-card w-full max-w-md p-6 sm:p-8">
        <div className="mb-5 flex items-center gap-3">
          <BrandSymbol size={44} />
          <h1 className="text-lg font-black text-[#0F172A]"><BrandName /></h1>
        </div>
        <h2 className="text-2xl font-black tracking-tight text-slate-800">Conectar este celular</h2>
        <p className="mt-2 text-sm font-medium leading-relaxed text-slate-500">
          Apunte la cámara al código que le muestra el administrador (en el PC: Lectores → su nombre → «Conectar celular»). Solo se hace una vez. Si su acueducto todavía no tiene dirección en internet, el celular debe estar en el Wi‑Fi de la oficina.
        </p>

        {camara && (
          <video aria-label="Cámara para leer el código" className="mt-5 aspect-square w-full rounded-2xl bg-slate-900 object-cover" muted playsInline ref={video} />
        )}
        {estado && <p className="mt-4 text-sm font-bold text-[#007A55]" role="status">{estado}</p>}
        {error && <p className="error-panel mt-4" role="alert">{error}</p>}

        <details className="mt-5" open={!camara}>
          <summary className="cursor-pointer text-sm font-bold text-[#007A55]">No me deja escanear: pegar el texto del código</summary>
          <form className="mt-3 grid gap-3" onSubmit={(evento) => { evento.preventDefault(); usarTexto(pegado) }}>
            <textarea className="min-h-24 rounded-[var(--radius-sm)] border border-[var(--border)] bg-white p-3 text-xs font-medium text-slate-800" onChange={(evento) => setPegado(evento.target.value)} placeholder="undreocol://emparejar?u=https://…" value={pegado} />
            <button className="primary" disabled={ocupado || !pegado.trim()} type="submit">Conectar</button>
          </form>
        </details>
      </section>
    </main>
  )
}
