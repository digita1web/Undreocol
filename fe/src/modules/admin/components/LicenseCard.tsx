import { useEffect, useState } from 'react'
import { Icon } from '../../../components/Icon'
import { formatDate } from '../../../utils/locale'
import { activateLicense, getLicense, LICENSE_INACTIVE_EVENT, renewLicense, saveLicense, type LicenseStatus } from '../services/licenseApi'

const ETIQUETA: Record<LicenseStatus['estado'], string> = {
  gracia: 'Vencida (en días de gracia)',
  invalida: 'No válida',
  otro_equipo: 'Es de otro PC',
  por_vencer: 'Por vencer',
  sin_licencia: 'Sin activar',
  vencida: 'Vencida: solo consulta',
  vigente: 'Vigente',
}

function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

/**
 * Ajustes → Licencia. Con el servidor en línea: activar con correo y contraseña y
 * «Actualizar licencia ahora». La clave pegada a mano queda como opción («Tengo una clave»).
 */
export function LicenseCard({ notify }: { notify: (message: string) => void }) {
  const [status, setStatus] = useState<LicenseStatus | null>(null)
  const [clave, setClave] = useState('')
  const [correo, setCorreo] = useState('')
  const [contrasena, setContrasena] = useState('')
  const [conClave, setConClave] = useState(false)
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    void getLicense(controller.signal).then(setStatus).catch(() => undefined)
    return () => controller.abort()
  }, [])

  async function run(accion: () => Promise<LicenseStatus>, aviso: (nuevo: LicenseStatus) => string, fallback: string) {
    setIsSaving(true)
    setError('')
    try {
      const nuevo = await accion()
      setStatus(nuevo)
      setClave('')
      setContrasena('')
      window.dispatchEvent(new CustomEvent(LICENSE_INACTIVE_EVENT)) // refresca el aviso superior
      notify(aviso(nuevo))
    } catch (actionError) {
      setError(errorText(actionError, fallback))
    } finally {
      setIsSaving(false)
    }
  }

  const enLinea = Boolean(status?.activacion_en_linea)
  const vinculado = Boolean(status?.vinculado)
  const mostrarActivar = enLinea && !conClave && (!vinculado || status?.estado === 'otro_equipo')
  const mostrarClave = !enLinea || conClave

  return (
    <article className="panel setting-card" data-testid="license-card">
      <span className="stat-icon"><Icon name="shield" /></span>
      <h3>Licencia</h3>
      {status ? (
        <>
          <p className="setting-card-note"><strong>{ETIQUETA[status.estado]}</strong>{status.acueducto ? ` · ${status.acueducto}` : ''}{status.vence ? ` · vence el ${formatDate(status.vence)}` : ''}</p>
          {status.cuenta && <p className="setting-card-note">Cuenta: {status.cuenta}</p>}
          <p className="setting-card-note">{status.mensaje}</p>
          {vinculado && status.aviso_renovacion && <p className="setting-card-note">Última actualización sin éxito: {status.aviso_renovacion}</p>}
        </>
      ) : <p className="setting-card-note">Consultando la licencia...</p>}

      {mostrarActivar && (
        <form className="license-activate" onSubmit={(event) => { event.preventDefault(); void run(() => activateLicense(correo.trim(), contrasena), (n) => `PC activado: ${n.acueducto ?? ''}. Desde ahora entre con ese correo y esa contraseña.`, 'No se pudo activar.') }}>
          <p className="setting-card-note">Se necesita internet solo para este paso.</p>
          <label>Correo del acueducto
            <input autoComplete="username" onChange={(event) => setCorreo(event.target.value)} type="email" value={correo} />
          </label>
          <label>Contraseña
            <input autoComplete="current-password" onChange={(event) => setContrasena(event.target.value)} type="password" value={contrasena} />
          </label>
          <button className="primary small" disabled={isSaving || !correo.includes('@') || contrasena.length < 4} type="submit">{isSaving ? 'Activando...' : 'Activar este PC'}</button>
        </form>
      )}

      {enLinea && vinculado && !conClave && status?.estado !== 'otro_equipo' && (
        <button className="ghost small" disabled={isSaving} onClick={() => void run(renewLicense, (n) => `Licencia actualizada: vence el ${n.vence ? formatDate(n.vence) : '-'}.`, 'No se pudo actualizar.')} type="button">
          {isSaving ? 'Actualizando...' : 'Actualizar licencia ahora'}
        </button>
      )}

      {mostrarClave && (
        <>
          <label>Clave de licencia nueva
            <textarea onChange={(event) => setClave(event.target.value)} placeholder="UNDREOCOL1.…" rows={3} spellCheck={false} value={clave} />
          </label>
          <button className="primary small" disabled={isSaving || clave.trim().length < 20} onClick={() => void run(() => saveLicense(clave.trim()), (n) => `Licencia instalada: ${n.mensaje}`, 'No se pudo guardar la licencia.')} type="button">{isSaving ? 'Guardando...' : 'Guardar licencia'}</button>
        </>
      )}
      {error && <p className="error-panel">{error}</p>}
      {enLinea && (
        <button className="link-button small" onClick={() => { setConClave(!conClave); setError('') }} type="button">
          {conClave ? 'Volver a activar con correo y contraseña' : 'Tengo una clave de licencia'}
        </button>
      )}
    </article>
  )
}
