import { useEffect, useState } from 'react'
import { Badge } from '../../../components/Badge'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import { StatCard } from '../../../components/StatCard'
import { TableCard } from '../../../components/TableCard'
import { buildPaginationSummary } from '../../../utils/pagination'
import type { Officer, SetPage } from '../../../types'
import { getAdminOfficerDetail, type AdminOfficerDetail } from '../services/adminApi'
import { formatDateTime, formatMoney, formatMonthYear } from '../../../utils/locale'

export function OfficerDetailPage({ officer: selectedOfficer, setPage }: { officer?: Officer; setPage: SetPage }) {
  const [detail, setDetail] = useState<AdminOfficerDetail | null>(null)
  const [error, setError] = useState('')
  const [pageNumber, setPageNumber] = useState(1)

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
  const summary = detail?.summary ?? { customers: officer.customers, pendingDeposit: 0, totalBill: 0, verifiedDeposit: 0 }
  const areas = officer.areas?.length ? officer.areas : [officer.area]
  const deposits = detail?.deposits ?? []
  const pageSize = 15
  const paginatedHistory = deposits.slice((pageNumber - 1) * pageSize, pageNumber * pageSize)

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
        </article>
        <div className="detail-main">
          <section className="stat-grid two compact-summary-cards">
            <StatCard stat={{ label: 'Suscriptores asignados', value: String(summary.customers), tone: 'blue' }} />
            <StatCard stat={{ label: 'Facturado este mes', value: formatCurrency(summary.totalBill), tone: 'blue' }} />
            <StatCard stat={{ label: 'Entregas verificadas', value: formatCurrency(summary.verifiedDeposit), tone: 'green' }} />
            <StatCard stat={{ label: 'En verificación', value: formatCurrency(summary.pendingDeposit), tone: 'orange' }} />
          </section>
          <article className="panel officer-area-panel compact-area-card">
            <div className="panel-title"><h3>Zonas asignadas</h3></div>
            <div className="area-chip-grid">{areas.map((area) => <span className="area-chip" key={area}>{area}</span>)}</div>
          </article>
        </div>
      </section>
      <TableCard footer={buildPaginationSummary(pageNumber, pageSize, deposits.length, 'entregas')} pagination={{ onPageChange: setPageNumber, page: pageNumber, pageSize, total: deposits.length }} title="Historial de entregas">
        <thead><tr><th>Fecha</th><th>Periodo</th><th>Suscriptores</th><th>Efectivo</th><th>QRIS</th><th>Total</th><th>Estado</th><th>Acciones</th></tr></thead>
        <tbody>
          {paginatedHistory.length === 0 && <tr><td colSpan={8}>El lector todavía no tiene entregas.</td></tr>}
          {paginatedHistory.map((deposit) => (
            <tr key={deposit.id}>
              <td>{formatDate(deposit.date)}</td>
              <td>{formatPeriod(deposit.period)}</td>
              <td>{deposit.customerCount}</td>
              <td>{formatCurrency(deposit.cash)}</td>
              <td>{formatCurrency(deposit.qris)}</td>
              <td>{formatCurrency(deposit.total)}</td>
              <td><Badge status={deposit.status === 'verified' ? 'Terverifikasi' : deposit.status === 'pending' ? 'Menunggu Verifikasi' : 'Ditolak'} /></td>
              <td><button className="link" onClick={() => {
                sessionStorage.setItem('pamsimas-selected-deposit-id', String(deposit.id))
                setPage('deposit-detail')
              }}>Ver detalle</button></td>
            </tr>
          ))}
        </tbody>
      </TableCard>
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
