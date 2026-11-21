import { useEffect, useState } from 'react'
import type { SetPage } from '../../../types'
import { getLicense, LICENSE_INACTIVE_EVENT, type LicenseStatus } from '../services/licenseApi'

/** Visible notice when the license is about to expire, in grace, expired or missing. */
export function LicenseBanner({ setPage }: { setPage: SetPage }) {
  const [status, setStatus] = useState<LicenseStatus | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const load = () => { void getLicense(controller.signal).then(setStatus).catch(() => undefined) }
    load()
    window.addEventListener(LICENSE_INACTIVE_EVENT, load)
    return () => { controller.abort(); window.removeEventListener(LICENSE_INACTIVE_EVENT, load) }
  }, [])

  if (!status || status.estado === 'vigente') return null
  const grave = status.restringido
  return (
    <div className={`license-banner ${grave ? 'license-banner-grave' : ''}`} data-testid="license-banner" role={grave ? 'alert' : 'status'}>
      <span>{status.mensaje}</span>
      <button className="ghost small" onClick={() => setPage('system-settings')} type="button">Ver licencia</button>
    </div>
  )
}
