import { useEffect, useState } from 'react'
import { Badge } from '../../../components/Badge'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import { StatCard } from '../../../components/StatCard'
import { TableCard } from '../../../components/TableCard'
import { buildPaginationSummary } from '../../../utils/pagination'
import type { Officer, SetPage } from '../../../types'
import { getAdminOfficerDetail, resetAdminOfficerPassword, type AdminOfficerDetail } from '../services/adminApi'
import { TemporaryPasswordModal } from '../../../components/TemporaryPasswordModal'
import { PairingQrModal } from '../../../components/PairingQrModal'
import { openMeterPhoto } from '../services/conflictsApi'
import { formatDateTime, formatMoney, formatMonthYear } from '../../../utils/locale'

export function OfficerDetailPage({ officer: selectedOfficer, setPage }: { officer?: Officer; setPage: SetPage }) {
  const [detail, setDetail] = useState<AdminOfficerDetail | null>(null)
  const [error, setError] = useState('')
  const [pageNumber, setPageNumber] = useState(1)
  const [isResetting, setIsResetting] = useState(false)
  const [temporaryPassword, setTemporaryPassword] = useState('')
  const [isPairingOpen, setIsPairingOpen] = useState(false)

  useEffect(() => {
    if (!selectedOfficer) return
    const controller = new AbortController()
    void getAdminOfficerDetail(selectedOfficer, controller.signal)
      .then(setDetail)
      .catch((fetchError) => {
        if (fetchError instanceof DOMException && fetchError.name === 'AbortError') return
        setError(fetchError instanceof Error ? fetchError.message : 'No se pudo cargar el detalle del lector.')
      })
    return () => controller.abort()
  }, [selectedOfficer])

  if (!selectedOfficer) {
    return (
      <>
        <button className="back-link" onClick={() => setPage('officers')}><Icon name="back" />Volver a lectores</button>
        <section className="error-panel"><strong>Ningún lector seleccionado</strong><p>Seleccione un lector de la tabla para ver su detalle.</p></section>
      </>
    )
  }

  const officer = detail?.officer ?? selectedOfficer

  async function resetPassword() {
    if (!officer) return
    if (!window.confirm(`¿Generar una contraseña temporal nueva para ${officer.name}? Se cerrarán sus sesiones abiertas.`)) return
    setIsResetting(true)
    try {
      setTemporaryPassword(await resetAdminOfficerPassword(officer))
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : 'No se pudo restablecer la contraseña.')
    } finally {
      setIsResetting(false)
    }
  }
  const summary = detail?.summary ?? { customers: officer.customers, pendingReadings: 0, recordedReadings: 0, totalBill: 0 }
  const areas = officer.areas?.length ? officer.areas : [officer.area]
  const readings = detail?.readings ?? []
  const pageSize = 15
  const paginatedHistory = readings.slice((pageNumber - 1) * pageSize, pageNumber * pageSize)

  return (
    <>
      <button className="back-link" onClick={() => setPage('officers')}><Icon name="back" />Lectores / Detalle</button>
      <PageHeader subtitle={`Cuenta, zonas y entregas de ${officer.name}.`} title="Detalle del lector" />
      {error && <section className="error-panel"><strong>No se pudo cargar el detalle</strong><p>{error}</p></section>}
      <section className="officer-detail-layout refined-detail">
        <article className="profile-card compact-profile-card officer-identity-card">
          {officer.photoUrl ? <img alt={officer.name} className="photo-avatar image-avatar large-image-avatar" src={officer.photoUrl} /> : <div className="photo-avatar">{officer.name.slice(0, 2).toUpperCase()}</div>}
          <h2>{officer.name}</h2>
          <Badge status={officer.status} />
          <dl>
            <dt>Código</dt><dd>{officer.id}</dd>
            <dt>Usuario</dt><dd>{officer.username}</dd>
            <dt>No HP</dt><dd>{officer.phone}</dd>
            <dt>Sector</dt><dd>{officer.dusun || '-'}</dd>
            <dt>Manzanas asignadas</dt><dd>{officer.rt || '-'}</dd>
            <dt>Barrio</dt><dd>{officer.kampung || '-'}</dd>
          </dl>
          <button className="primary block" onClick={() => setPage('officers')}>Editar datos</button>
          <button className="primary block" onClick={() => setIsPairingOpen(true)} type="button">Conectar celular (QR)</button>
          <button className="ghost block" disabled={isResetting} onClick={() => void resetPassword()} type="button">{isResetting ? 'Generando...' : 'Restablecer contraseña'}</button>
        </article>
        <div className="detail-main">
          <section className="stat-grid two compact-summary-cards">
            <StatCard stat={{ label: 'Suscriptores asignados', value: String(summary.customers), tone: 'blue' }} />
            <StatCard stat={{ label: 'Facturado este mes', value: formatCurrency(summary.totalBill), tone: 'blue' }} />
            <StatCard stat={{ label: 'Lecturas del periodo', value: String(summary.recordedReadings), tone: 'green' }} />
            <StatCard stat={{ label: 'Lecturas pendientes', value: String(summary.pendingReadings), tone: 'orange' }} />
          </section>
          <article className="panel officer-area-panel compact-area-card">
            <div className="panel-title"><h3>Zonas asignadas</h3></div>
            <div className="area-chip-grid">{areas.map((area) => <span className="area-chip" key={area}>{area}</span>)}</div>
          </article>
        </div>
      </section>
      <TableCard footer={buildPaginationSummary(pageNumber, pageSize, readings.length, 'lecturas')} pagination={{ onPageChange: setPageNumber, page: pageNumber, pageSize, total: readings.length }} title="Lecturas registradas">
        <thead><tr><th>Fecha</th><th>Periodo</th><th>Código</th><th>Suscriptor</th><th>Lectura anterior</th><th>Lectura actual</th><th>Consumo</th><th>Foto</th></tr></thead>
        <tbody>
          {paginatedHistory.length === 0 && <tr><td colSpan={8}>El lector todavía no ha registrado lecturas.</td></tr>}
          {paginatedHistory.map((reading) => (
            <tr key={reading.id}>
              <td>{formatDate(reading.recordedAt)}</td>
              <td>{formatPeriod(reading.period)}</td>
              <td>{reading.customerCode}</td>
              <td>{reading.customerName}</td>
              <td>{reading.previousMeter} m³</td>
              <td>{reading.currentMeter} m³</td>
              <td><strong>{reading.usage} m³</strong></td>
              <td>
                {reading.hasPhoto
                  ? <button className="link" onClick={() => void openMeterPhoto('reading', reading.id).catch((photoError: unknown) => setError(photoError instanceof Error ? photoError.message : 'No se pudo abrir la foto.'))} type="button">Ver foto</button>
                  : <small className="muted">Sin foto</small>}
                {reading.ocrValue !== null && reading.ocrValue !== reading.currentMeter && <><br /><small className="muted">OCR: {reading.ocrValue}</small></>}
              </td>
            </tr>
          ))}
        </tbody>
      </TableCard>
      {temporaryPassword && <TemporaryPasswordModal name={officer.name} onClose={() => setTemporaryPassword('')} password={temporaryPassword} username={officer.username} />}
      {isPairingOpen && <PairingQrModal officer={officer} onClose={() => setIsPairingOpen(false)} />}
    </>
  )
}

function formatCurrency(value: number) {
  return formatMoney(value)
}

function formatDate(value?: string | null) {
  if (!value) return '-'
  return formatDateTime(value)
}

function formatPeriod(value: string) {
  const [year, month] = value.split('-').map(Number)
  return formatMonthYear(year, month)
}
