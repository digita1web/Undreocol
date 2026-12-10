import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { createOfficerPairingCode, getPairingMode, type OfficerPairingCode, type PairingMode } from '../modules/admin/services/adminApi'
import { esDireccionLocal } from '../app/native/servidor'
import type { Officer } from '../types'

/**
 * QR para conectar el celular de un lector con la app (APK). Lleva un código de un solo uso que vale
 * pocos minutos y NO lleva la contraseña. Dos modos, según el servidor (GET /admin/emparejamiento):
 *  - «publico»: dirección <acueducto>.undreocol.com con certificado público → QR sin huella; sirve
 *    desde cualquier lugar con internet, y el administrador puede abrir esta pantalla desde donde sea.
 *  - «red_local»: dirección del PC en la red de la oficina + huella de su CA → esta pantalla debe
 *    abrirse con esa dirección (no «localhost»), porque el QR lleva la dirección actual.
 * Se pregunta el modo ANTES de pedir el código, para no gastar uno que no serviría.
 */
export function PairingQrModal({ officer, onClose }: { officer: Officer; onClose: () => void }) {
  const [modo, setModo] = useState<PairingMode | null>(null)
  const [codigo, setCodigo] = useState<OfficerPairingCode | null>(null)
  const [qr, setQr] = useState('')
  const [texto, setTexto] = useState('')
  const [error, setError] = useState('')
  const [segundos, setSegundos] = useState(0)
  const [version, setVersion] = useState(0)
  const [copiado, setCopiado] = useState(false)
  const origen = window.location.origin
  const direccionBuena = window.location.protocol === 'https:' && esDireccionLocal(window.location.hostname)
  const puedePedir = modo?.modo === 'publico' || (modo?.modo === 'red_local' && direccionBuena)

  useEffect(() => {
    let vigente = true
    void getPairingMode()
      .then((m) => { if (vigente) setModo(m) })
      .catch((causa) => { if (vigente) setError(causa instanceof Error ? causa.message : 'No se pudo consultar el servidor.') })
    return () => { vigente = false }
  }, [])

  useEffect(() => {
    if (!puedePedir) return undefined
    let vigente = true
    void createOfficerPairingCode(officer)
      .then(async (nuevo) => {
        if (!vigente) return
        const contenido = nuevo.urlPublica
          ? `undreocol://emparejar?u=${encodeURIComponent(nuevo.urlPublica)}&c=${nuevo.code}`
          : `undreocol://emparejar?u=${encodeURIComponent(origen)}&f=${nuevo.caFingerprint}&c=${nuevo.code}`
        const imagen = await QRCode.toDataURL(contenido, { errorCorrectionLevel: 'M', margin: 1, scale: 8 })
        if (!vigente) return
        setCodigo(nuevo); setTexto(contenido); setQr(imagen); setError(''); setCopiado(false)
      })
      .catch((causa) => { if (vigente) setError(causa instanceof Error ? causa.message : 'No se pudo generar el código.') })
    return () => { vigente = false }
  }, [officer, origen, puedePedir, version])

  useEffect(() => {
    if (!codigo) return undefined
    const marcar = () => setSegundos(Math.max(0, Math.round((new Date(codigo.expiresAt).getTime() - Date.now()) / 1000)))
    const arranque = window.setTimeout(marcar, 0)
    const reloj = window.setInterval(marcar, 1000)
    return () => { window.clearTimeout(arranque); window.clearInterval(reloj) }
  }, [codigo])

  const vencido = Boolean(codigo) && segundos === 0
  const enlaceApk = modo?.urlPublica ? `${modo.urlPublica}/app.apk` : `http://${window.location.hostname}/app.apk`

  return (
    <div className="modal-backdrop" role="presentation">
      <section aria-label="Conectar celular" className="modal payment-modal">
        <div className="modal-head">
          <div>
            <h2>Conectar el celular de {officer.name}</h2>
            <p>En el celular: abra la app UndreoCol, toque «Escanear» y apunte la cámara a este código. Sirve <strong>una sola vez</strong>.</p>
          </div>
        </div>
        <div className="modal-grid one-column" style={{ justifyItems: 'center', textAlign: 'center' }}>
          {modo?.modo === 'red_local' && !direccionBuena && <p className="error-panel">Abra UndreoCol en este PC con la dirección de la red (el ícono «UndreoCol» del escritorio), no con «localhost»: el código lleva esa dirección.</p>}
          {modo?.modo === 'sin_configurar' && <p className="error-panel">Este servidor todavía no tiene el certificado de la red local listo ni una dirección en internet. Ejecute la reparación del servidor y vuelva a intentar.</p>}
          {error && <p className="error-panel">{error}</p>}
          {qr && (
            <>
              <img alt="Código QR de emparejamiento" height={280} src={qr} style={{ opacity: vencido ? 0.2 : 1 }} width={280} />
              <strong>{vencido ? 'El código venció' : `Vale ${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')} más`}</strong>
              {codigo?.caFingerprint
                ? <small className="muted">Huella del certificado: {codigo.caFingerprint.slice(0, 8)}…{codigo.caFingerprint.slice(-8)}</small>
                : <small className="muted">Dirección: {codigo?.urlPublica} · funciona también con datos móviles</small>}
            </>
          )}
          <details style={{ width: '100%', textAlign: 'left' }}>
            <summary>¿No tiene la app? ¿La cámara no lee el código?</summary>
            <ol>
              <li>Para instalar la app, en el celular{modo?.urlPublica ? '' : ' (Wi‑Fi de la oficina)'} abra en Chrome <strong>{enlaceApk}</strong> y permita «instalar apps desconocidas» cuando lo pida.</li>
              <li>Si la cámara no lee el código, envíese este texto al celular (por ejemplo por WhatsApp) y péguelo en la app, en «pegar el texto del código»:</li>
            </ol>
            <textarea aria-label="Texto del código" readOnly rows={3} style={{ width: '100%', fontSize: 11 }} value={texto} />
            <button className="ghost" disabled={!texto} onClick={() => void navigator.clipboard?.writeText(texto).then(() => setCopiado(true)).catch(() => undefined)} type="button">{copiado ? 'Copiado' : 'Copiar texto'}</button>
          </details>
        </div>
        <div className="modal-foot">
          <button className="ghost" disabled={!puedePedir} onClick={() => { setCodigo(null); setQr(''); setVersion((v) => v + 1) }} type="button">Generar otro código</button>
          <button className="primary" onClick={onClose} type="button">Cerrar</button>
        </div>
      </section>
    </div>
  )
}
