import { useState } from 'react'

/** Shows a reader's temporary password once; it cannot be retrieved later. */
export function TemporaryPasswordModal({ name, onClose, password, username }: { name: string; onClose: () => void; password: string; username: string }) {
  const [copied, setCopied] = useState(false)

  return (
    <div className="modal-backdrop" role="presentation">
      <section aria-label="Contraseña temporal" className="modal payment-modal">
        <div className="modal-head">
          <div>
            <h2>Contraseña temporal</h2>
            <p>Entréguela a {name}. Se muestra <strong>una sola vez</strong>; al ingresar deberá cambiarla.</p>
          </div>
        </div>
        <div className="modal-grid one-column">
          <div className="total-box">
            <span>Usuario: {username}</span>
            <strong style={{ letterSpacing: '0.12em' }}>{password}</strong>
          </div>
          <small className="muted">Si se pierde, use "Restablecer contraseña" en la ficha del lector para generar otra.</small>
        </div>
        <div className="modal-foot">
          <button className="ghost" onClick={() => void navigator.clipboard?.writeText(password).then(() => setCopied(true)).catch(() => undefined)} type="button">{copied ? 'Copiada' : 'Copiar'}</button>
          <button className="primary" onClick={onClose} type="button">Ya la anoté</button>
        </div>
      </section>
    </div>
  )
}
