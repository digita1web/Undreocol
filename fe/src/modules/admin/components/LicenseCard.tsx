import { useEffect, useState } from 'react'
import { Icon } from '../../../components/Icon'
import { formatDate } from '../../../utils/locale'
import { getLicense, LICENSE_INACTIVE_EVENT, saveLicense, type LicenseStatus } from '../services/licenseApi'

const ETIQUETA: Record<LicenseStatus['estado'], string> = {
  gracia: 'Vencida (en días de gracia)',
  invalida: 'No válida',
  por_vencer: 'Por vencer',
  sin_licencia: 'Sin licencia',
  vencida: 'Vencida: solo consulta',
  vigente: 'Vigente',
}

/** Ajustes → Licencia: estado y campo para pegar la clave de renovación. */
export function LicenseCard({ notify }: { notify: (message: string) => void }) {
  const [status, setStatus] = useState<LicenseStatus | null>(null)
  const [clave, setClave] = useState('')
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    void getLicense(controller.signal).then(setStatus).catch(() => undefined)
    return () => controller.abort()
  }, [])

  async function save() {
    setIsSaving(true)
    setError('')
    try {
      const nuevo = await saveLicense(clave.trim())
      setStatus(nuevo)
      setClave('')
      window.dispatchEvent(new CustomEvent(LICENSE_INACTIVE_EVENT)) // refresca el aviso superior
      notify(`Licencia instalada: ${nuevo.mensaje}`)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar la licencia.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <article className="panel setting-card" data-testid="license-card">
      <span className="stat-icon"><Icon name="shield" /></span>
      <h3>Licencia</h3>
      {status ? (
        <>
          <p className="setting-card-note"><strong>{ETIQUETA[status.estado]}</strong>{status.acueducto ? ` · ${status.acueducto}` : ''}{status.vence ? ` · vence el ${formatDate(status.vence)}` : ''}</p>
          <p className="setting-card-note">{status.mensaje}</p>
        </>
      ) : <p className="setting-card-note">Consultando la licencia...</p>}
      <label>Clave de licencia nueva
        <textarea onChange={(event) => setClave(event.target.value)} placeholder="UNDREOCOL1.…" rows={3} spellCheck={false} value={clave} />
      </label>
      {error && <p className="error-panel">{error}</p>}
      <button className="primary small" disabled={isSaving || clave.trim().length < 20} onClick={() => void save()} type="button">{isSaving ? 'Guardando...' : 'Guardar licencia'}</button>
    </article>
  )
}
