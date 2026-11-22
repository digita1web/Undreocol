import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { PageHeader } from '../../../components/PageHeader'

/**
 * «Conectar un celular»: un solo código QR que abre en el celular la guía
 * http://IP/conectar (la sirve Caddy en el puerto 80, ver Caddyfile.plantilla):
 * ahí se descarga e instala el certificado, se comprueba y se instala la app.
 */
export function ConnectPhonePage() {
  const host = window.location.hostname
  const esLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1'
  const guia = `http://${host}/conectar`
  const app = `${window.location.origin}/lector`
  const [qr, setQr] = useState('')

  useEffect(() => {
    void QRCode.toDataURL(guia, { errorCorrectionLevel: 'M', margin: 1, scale: 10, color: { dark: '#0f172a', light: '#ffffff' } }).then(setQr)
  }, [guia])

  return (
    <>
      <PageHeader subtitle="Para que un lector use UndreoCol en su celular, sin escribir direcciones." title="Conectar un celular" />
      {esLocal && (
        <p className="error-panel">Abra UndreoCol con la dirección de la red (el ícono «UndreoCol» del escritorio), no con «localhost»: el código QR debe llevar la dirección que usan los celulares.</p>
      )}
      <section className="conectar-rejilla">
        <article className="panel conectar-qr" id="hoja-conectar">
          <h2>Escanee este código con la cámara del celular</h2>
          {qr ? <img alt={`Código QR para ${guia}`} height={300} src={qr} width={300} /> : <div className="conectar-qr-espera">Generando el código…</div>}
          <p className="conectar-direccion">{guia}</p>
          <p className="setting-card-note">El celular debe estar conectado al <strong>Wi‑Fi de la oficina</strong>.</p>
          <button className="primary small no-imprimir" onClick={() => window.print()} type="button">Imprimir este código</button>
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
          <p className="setting-card-note">Los usuarios y contraseñas de los lectores se crean en <strong>Registros → Lectores</strong>.</p>
        </article>
      </section>
    </>
  )
}
