import { Badge } from '../../../components/Badge'
import { Icon } from '../../../components/Icon'
import { TableCard } from '../../../components/TableCard'
import type { SetPage } from '../../../types'
import type { FieldCustomer } from '../data/petugasData'
import { getFieldPaymentStatus } from '../data/petugasData'
import { formatMoney, formatMonthYear, statusLabel } from '../../../utils/locale'

type FieldCustomerDetailPageProps = {
  customer: FieldCustomer
  onPay: (customer: FieldCustomer) => void
  setPage: SetPage
}

export function FieldCustomerDetailPage({ customer, onPay, setPage }: FieldCustomerDetailPageProps) {
  const usage = customer.currentMeter - customer.lastMeter
  const paymentStatus = getFieldPaymentStatus(customer)
  const history = [...(customer.meterHistory ?? [])].sort((left, right) => right.period.localeCompare(left.period))

  return (
    <>
      <button className="back-link" onClick={() => setPage('field-customers')}>
        <Icon name="back" />
        Volver
      </button>
      <PageTitle title="Detalle del suscriptor" />
      <div className="detail-grid field-detail-clean field-customer-detail-grid">
        <section className="profile-card">
          <div className="big-avatar">
            <Icon name="user" />
          </div>
          <h2>{customer.name}</h2>
          <Badge status="Aktif" />
          <dl>
            <dt>Zona</dt>
            <dd>{customer.zone}</dd>
            <dt>Barrio</dt>
            <dd>{customer.kampung}</dd>
            <dt>Dirección</dt>
            <dd>{customer.address}</dd>
            <dt>Última lectura</dt>
            <dd>{customer.meterSubmittedAt ?? 'Sin lectura este mes'}</dd>
            <dt>Estado de la factura</dt>
            <dd>{statusLabel(paymentStatus)}</dd>
          </dl>
        </section>

        <section className="panel bill-highlight field-bill-card">
          <div className="panel-title">
            <h3><Icon name="receipt" />Factura del mes</h3>
            <span className="pill-soft">{formatPeriodLabel(customer.billingPeriod)}</span>
          </div>
          <div className="stat-grid three compact-stats">
            <div>
              <small>Consumo</small>
              <strong>{usage} m3</strong>
            </div>
            <div>
              <small>Total</small>
              <strong className={customer.billStatus === 'Lunas' ? 'money-blue' : 'money-red'}>{formatMoney(customer.billAmount)}</strong>
            </div>
            <div>
              <small>Estado</small>
              <span className="field-status-inline"><Badge status={paymentStatus} /></span>
            </div>
          </div>
          {paymentStatus === 'Belum Input Meter' ? (
            <button className="ghost block" onClick={() => setPage('field-meter')}>
              <Icon name="chart" />
              Registrar lectura primero
            </button>
          ) : (
            <button className="primary block" disabled={paymentStatus !== 'Belum Membayar'} onClick={() => onPay(customer)}>
              <Icon name="money" />
              {paymentStatus === 'Belum Membayar' ? 'Registrar pago' : 'Pago registrado'}
            </button>
          )}
        </section>
      </div>

      <div className="field-history-separated">
        <TableCard title="Historial de consumo y pagos">
          <thead>
            <tr>
              <th>Periodo</th>
              <th>Lectura anterior</th>
              <th>Lectura actual</th>
              <th>Consumo</th>
              <th>Factura</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            {history.length === 0 ? (
              <tr><td colSpan={6}>Este suscriptor todavía no tiene historial.</td></tr>
            ) : history.map((reading) => (
              <tr key={reading.period}>
                <td><strong>{formatPeriodLabel(reading.period)}</strong></td>
                <td>{reading.previousMeter}</td>
                <td>{reading.currentMeter}</td>
                <td><strong>{reading.usage} m3</strong></td>
                <td><strong>{formatMoney(reading.billAmount)}</strong></td>
                <td><Badge status={reading.status ?? 'Menunggak'} /></td>
              </tr>
            ))}
          </tbody>
        </TableCard>
      </div>
    </>
  )
}

function formatPeriodLabel(period?: string | null) {
  const value = period && /^\d{4}-\d{2}$/.test(period) ? period : `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`
  const [year, month] = value.split('-').map(Number)

  return formatMonthYear(year, month)
}

function PageTitle({ title }: { title: string }) {
  return (
    <div className="page-header simple-header">
      <div>
        <h1>{title}</h1>
      </div>
    </div>
  )
}
