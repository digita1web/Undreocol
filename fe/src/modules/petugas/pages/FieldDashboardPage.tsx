import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import { StatCard } from '../../../components/StatCard'
import type { CSSProperties } from 'react'
import type { FieldCustomer } from '../data/petugasData'
import type { SetPage } from '../../../types'
import type { FieldDashboardSummary } from '../../../app/services/fieldRepository'
import { formatMoney } from '../../../utils/locale'

type FieldDashboardPageProps = {
  customers: FieldCustomer[]
  setPage: SetPage
  summary?: FieldDashboardSummary | null
}

export function FieldDashboardPage({ customers, setPage, summary }: FieldDashboardPageProps) {
  const assignedCustomers = summary?.assignedCustomers ?? customers.length
  const paidCustomers = summary?.paidCustomers ?? customers.filter((customer) => customer.billStatus === 'Lunas').length
  // Counted from the route on the phone, which includes readings still
  // waiting to be synchronised (offline).
  const period = summary?.period
  const recordedFromPhone = customers.filter((customer) => period
    ? customer.meterHistory?.some((reading) => reading.period === period)
    : customer.meterStatus === 'Sudah Dicatat').length
  const recordedMeters = customers.length > 0 ? recordedFromPhone : summary?.recordedMeters ?? 0
  const monthlyBills = summary?.monthlyBillTotal ?? customers.reduce((total, customer) => total + customer.billAmount, 0)
  const progress = assignedCustomers > 0 ? Math.round((recordedMeters / assignedCustomers) * 100) : 0
  const paidProgress = assignedCustomers > 0 ? Math.round((paidCustomers / assignedCustomers) * 100) : 0

  return (
    <>
      <PageHeader subtitle="Resumen de sus lecturas del mes." title="Inicio" />
      <div className="stat-grid three">
        <StatCard stat={{ label: 'Suscriptores asignados', value: String(assignedCustomers), tone: 'blue' }} />
        <StatCard stat={{ label: 'Facturado este mes', value: formatMoney(monthlyBills), tone: 'muted' }} />
        <StatCard stat={{ label: 'Lecturas pendientes', note: 'Suscriptores sin lectura este mes', value: String(Math.max(assignedCustomers - recordedMeters, 0)), tone: 'orange' }} />
      </div>

      <div className="dashboard-grid">
        <section className="panel payment-panel">
          <div className="panel-title">
            <h3>Avance de lecturas</h3>
            <strong>{progress}%</strong>
          </div>
          <p>
            <b className="money-blue">{recordedMeters}</b> / {assignedCustomers}
          </p>
          <small>Lecturas registradas</small>
          <div className="progress">
            <span style={{ width: `${progress}%` }} />
          </div>
          <button className="primary centered-action" onClick={() => setPage('field-meter')}>
            <Icon name="plus" />
            Nueva lectura
          </button>
        </section>

        <section className="panel">
          <div className="panel-title">
            <h3>Pagos del mes</h3>
          </div>
          <div className="donut-wrap">
            <div className="donut" style={{ '--paid': `${paidProgress}%` } as CSSProperties}>
              <strong>{paidCustomers}</strong>
              <span>Pagado</span>
            </div>
            <div className="legend-list">
              <span><i className="dot blue" />Pagaron <b>{paidCustomers} suscriptores</b></span>
              <span><i className="dot muted-dot" />Sin pagar <b>{assignedCustomers - paidCustomers} suscriptores</b></span>
            </div>
          </div>
        </section>
      </div>
    </>
  )
}
