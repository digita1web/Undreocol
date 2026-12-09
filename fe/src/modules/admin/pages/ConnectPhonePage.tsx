import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { PageHeader } from '../../../components/PageHeader'

/**
 * «Conectar un celular»: un solo código QR que abre en el celular la guía
 * http://IP/conectar (la sirve Caddy en el puerto 80, ver Caddyfile.plantilla):
 * ahí se descarga e instala el certificado, se comprueba y se instala la app.
 */
/** Formato estándar de QR de Wi‑Fi (lo leen la cámara de Android 10+ y de iOS 11+). Escapa \ ; , : " */
function textoWifi(ssid: string, clave: string, oculta: boolean) {
  const esc = (v: string) => v.replace(/([\\;,:"])/g, '\\$1')
  return clave ? `WIFI:T:WPA;S:${esc(ssid)};P:${esc(clave)};H:${oculta};;` : `WIFI:T:nopass;S:${esc(ssid)};H:${oculta};;`
}

export function ConnectPhonePage() {
  const host = window.location.hostname
  const esLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1'
  const guia = `http://${host}/conectar`
  const app = `${window.location.origin}/lector`
  const [qr, setQr] = useState('')
  const apk = `http://${host}/app.apk`
  const [qrApk, setQrApk] = useState('')
  // Huella SHA-256 del APK que sirve ESTE PC, para compararla con la de la página de UndreoCol
  // (el APK se baja por HTTP: si alguien lo cambiara en el Wi‑Fi, la huella no coincidiría).
  const [huellaApk, setHuellaApk] = useState<string | null>(null)
  // Wi‑Fi de la oficina: solo en memoria (no se guarda ni se envía a ningún lado).
  const [ssid, setSsid] = useState('')
  const [claveWifi, setClaveWifi] = useState('')
  const [oculta, setOculta] = useState(false)
  const [qrWifi, setQrWifi] = useState('')
  useEffect(() => {
    if (!ssid.trim()) return
    void QRCode.toDataURL(textoWifi(ssid.trim(), claveWifi, oculta), { errorCorrectionLevel: 'M', margin: 1, scale: 8 }).then(setQrWifi)
  }, [ssid, claveWifi, oculta])

  useEffect(() => {
    void QRCode.toDataURL(guia, { errorCorrectionLevel: 'M', margin: 1, scale: 10, color: { dark: '#0f172a', light: '#ffffff' } }).then(setQr)
  }, [guia])

  useEffect(() => {
    let vigente = true
    fetch('/app/UndreoCol-Lector.apk.sha256', { cache: 'no-store' })
      .then((respuesta) => (respuesta.ok ? respuesta.text() : ''))
      .then((texto) => { if (vigente) setHuellaApk(/^([0-9a-f]{64})\s/i.exec(`${texto} `)?.[1]?.toLowerCase() ?? '') })
      .catch(() => { if (vigente) setHuellaApk('') })
    return () => { vigente = false }
  }, [])

  useEffect(() => {
    void QRCode.toDataURL(apk, { errorCorrectionLevel: 'M', margin: 1, scale: 8, color: { dark: '#0f172a', light: '#ffffff' } }).then(setQrApk)
  }, [apk])

  return (
    <>
      <PageHeader subtitle="Para que un lector use UndreoCol en su celular, sin escribir direcciones." title="Conectar un celular" />
      {esLocal && (
        <p className="error-panel">Abra UndreoCol con la dirección de la red (el ícono «UndreoCol» del escritorio), no con «localhost»: el código QR debe llevar la dirección que usan los celulares.</p>
      )}
      <section className="conectar-rejilla">
        <article className="panel conectar-qr no-imprimir" id="hoja-app">
          <h2>Opción recomendada: la app UndreoCol</h2>
          {qrApk ? <img alt={`Código QR para ${apk}`} height={240} src={qrApk} width={240} /> : <div className="conectar-qr-espera">Generando el código…</div>}
          <p className="conectar-direccion">{apk}</p>
          <p className="setting-card-note">Con el celular en el <strong>Wi‑Fi de la oficina</strong>, escanee este código, instale la app (Android pedirá permitir «instalar apps desconocidas»). Después, en <strong>Lectores → su nombre → «Conectar celular (QR)»</strong> se genera el código personal del lector. No hay que instalar ningún certificado.</p>
          {huellaApk && (
            <p className="setting-card-note">Huella SHA‑256 de la app de este PC: <code style={{ wordBreak: 'break-all' }}>{huellaApk}</code><br />Debe ser la misma que muestra la página de UndreoCol junto al botón de la app (comparen al menos el principio y el final).</p>
          )}
          {huellaApk === '' && <p className="setting-card-note">Este PC todavía no trae la app del lector: actualice UndreoCol (Ajustes → Actualizaciones) cuando haya una versión nueva.</p>}
        </article>
        <article className="panel conectar-qr" id="hoja-conectar">
          <h2>Sin la app: escanee este código para instalar el certificado a mano</h2>
          {qr ? <img alt={`Código QR para ${guia}`} height={300} src={qr} width={300} /> : <div className="conectar-qr-espera">Generando el código…</div>}
          <p className="conectar-direccion">{guia}</p>
          <p className="setting-card-note">El celular debe estar conectado al <strong>Wi‑Fi de la oficina</strong>, no a datos móviles.</p>
          <p className="setting-card-note conectar-ayuda-error">
            ¿Sale <em>«No se puede acceder a este sitio»</em> (ERR_ADDRESS_UNREACHABLE)? El celular no está en el Wi‑Fi de la oficina (o tiene los datos móviles prendidos y el Wi‑Fi sin internet), o el PC está apagado. Conéctelo al Wi‑Fi de la oficina, apague los datos móviles y vuelva a intentar.
          </p>
          <button className="primary small no-imprimir" onClick={() => window.print()} type="button">Imprimir este código</button>
        </article>
        <article className="panel conectar-qr" id="hoja-wifi">
          <h2>Paso 0 (opcional): unir el celular al Wi‑Fi de la oficina</h2>
          <div className="no-imprimir">
            <label>Nombre de la red (SSID)<input autoComplete="off" onChange={(e) => setSsid(e.target.value)} type="text" value={ssid} /></label>
            <label>Contraseña del Wi‑Fi<input autoComplete="off" onChange={(e) => setClaveWifi(e.target.value)} type="text" value={claveWifi} /></label>
            <label><input checked={oculta} onChange={(e) => setOculta(e.target.checked)} type="checkbox" /> La red es oculta</label>
          </div>
          {ssid.trim() && qrWifi ? <img alt="Código QR para unirse al Wi‑Fi de la oficina" height={240} src={qrWifi} width={240} /> : <p className="setting-card-note">Escriba el nombre y la contraseña para generar el código.</p>}
          <p className="setting-card-note">La cámara del celular ofrece «Unirse a la red». La contraseña <strong>no se guarda</strong> en UndreoCol: solo aparece en este código. Si lo imprime, guárdelo en la oficina, no lo pegue en un lugar público.</p>
          <button className="primary small no-imprimir" disabled={!ssid.trim() || !qrWifi} onClick={() => window.print()} type="button">Imprimir este código</button>
        </article>
        <article className="panel conectar-pasos no-imprimir">
          <h2>Qué hace el lector (una sola vez por celular)</h2>
          <ol>
            <li><strong>Escanea el código</strong> con la cámara y toca el enlace que aparece.</li>
            <li><strong>Instala el certificado de seguridad</strong> siguiendo la guía que se abre (tarda un minuto). La guía le dice si quedó bien.</li>
            <li>Toca <strong>«Abrir UndreoCol»</strong>, entra con su usuario y toca <strong>«Instalar app»</strong>: queda el ícono en el celular.</li>
          </ol>
          <p className="setting-card-note">Después trabaja sin señal en la calle; las lecturas se envían solas al volver al Wi‑Fi de la oficina.</p>
          <p className="setting-card-note">¿El lector ya tiene el certificado? Puede abrir directamente <strong>{app}</strong>.</p>
          <p className="setting-card-note">Solo la <strong>primera vez</strong> (certificado e instalación de la app) exige estar en el Wi‑Fi de la oficina. Con la app instalada, abrirla y tomar lecturas no necesita señal.</p>
          <p className="setting-card-note">Si el QR deja de funcionar para todos, probablemente cambió la dirección del PC (IP). Ejecute <strong>CAMBIAR-IP</strong> en el PC o reserve su IP en el router, y vuelva a imprimir este código.</p>
          <p className="setting-card-note">Los usuarios y contraseñas de los lectores se crean en <strong>Registros → Lectores</strong>.</p>
        </article>
      </section>
    </>
  )
}
