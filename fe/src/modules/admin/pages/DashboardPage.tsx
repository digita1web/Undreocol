import { useEffect, useState } from 'react'
import { PageHeader } from '../../../components/PageHeader'
import { StatCard } from '../../../components/StatCard'
import { appEnvironment } from '../../../app/config/environment'
import { resolvePath } from '../../../app/router/routeConfig'
import { subscribeToRealtimeUpdates } from '../../../app/services/realtimeService'
import { getDashboardSummary } from '../services/adminApi'
import type { DashboardSummary, SetPage, Stat } from '../../../types'
import { formatDateTime, formatLongDate, formatMoney, formatNumber } from '../../../utils/locale'

type DashboardPageProps = {
  setPage: SetPage
}

export function DashboardPage({ setPage }: DashboardPageProps) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const controller = new AbortController()

    void loadDashboard(controller.signal)
    const refreshTimer = appEnvironment.useMockApi ? window.setInterval(() => {
      void getDashboardSummary().then(setSummary).catch(() => undefined)
    }, 5_000) : undefined
    const unsubscribeRealtime = subscribeToRealtimeUpdates(['dashboard', 'finance', 'deposits', 'field', 'receipts'], () => {
      void getDashboardSummary().then(setSummary).catch(() => undefined)
    })

    return () => {
      controller.abort()
      if (refreshTimer) window.clearInterval(refreshTimer)
      unsubscribeRealtime()
    }
  }, [])

  async function loadDashboard(signal?: AbortSignal) {
    setError(null)
    setIsLoading(true)

    try {
      const dashboardSummary = await getDashboardSummary(signal)
      setSummary(dashboardSummary)
    } catch (fetchError) {
      if (fetchError instanceof DOMException && fetchError.name === 'AbortError') {
        return
      }

      setError(fetchError instanceof Error ? fetchError.message : 'No se pudo cargar el inicio')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <>
      <PageHeader
        action={<button className="ghost">{summary?.periodLabel ?? 'Cargando periodo...'}</button>}
        subtitle="Resumen de la gestión del acueducto"
        title="Inicio"
      />

      {error && <DashboardError message={error} onRetry={() => void loadDashboard()} />}
      {isLoading && <DashboardSkeleton />}
      {!isLoading && summary && <DashboardContent setPage={setPage} summary={summary} />}
    </>
  )
}

function DashboardContent({ setPage, summary }: { setPage: SetPage; summary: DashboardSummary }) {
  const stats: Stat[] = [
    {
      label: 'Suscriptores activos',
      note: 'Con servicio activo',
      tone: 'blue',
      value: formatNumber(summary.activeCustomers),
    },
    {
      label: 'Recaudado este mes',
      note: 'Pagos registrados en oficina',
      tone: 'green',
      value: formatCurrency(summary.collectedThisMonth),
    },
    {
      label: 'Facturas por pagar',
      note: 'Pendientes de todos los periodos',
      tone: 'orange',
      value: formatNumber(summary.unpaidBills),
    },
    {
      label: 'Gastos del mes',
      tone: 'muted',
      value: formatCurrency(summary.monthlyExpenses),
    },
  ]

  return (
    <>
      <BillingWindowBanner billingWindow={summary.billingWindow} />
      <section className="stat-grid four">
        {stats.map((stat) => (
          <StatCard key={stat.label} stat={stat} />
        ))}
      </section>
      <section className="dashboard-grid">
        <article className="panel payment-panel">
          <div className="panel-title">
            <h3>Porcentaje de pago del mes</h3>
            <button className="icon-btn">...</button>
          </div>
          <div className="progress split">
            <span style={{ width: `${summary.payment.paidPercentage}%` }} />
          </div>
          <div className="payment-legend">
            <div>
              <i className="dot blue" /> <small>PAGARON</small>
              <strong>{summary.payment.paidPercentage}%</strong>
            </div>
            <div>
              <i className="dot red" /> <small>SIN PAGAR</small>
              <strong>{summary.payment.unpaidPercentage}%</strong>
            </div>
          </div>
        </article>
        <article className="panel cash-summary">
          <div className="panel-title">
            <h3>Resumen de caja</h3>
          </div>
          {summary.accounts.map((account) => (
            <div className="row-item" key={account.type}>
              <span>{account.name}</span>
              <strong>{formatCurrency(account.balance)}</strong>
            </div>
          ))}
          <a
            className="primary"
            href={resolvePath('cash')}
            onClick={(event) => {
              event.preventDefault()
              setPage('cash')
            }}
          >
            {'Ver caja ->'}
          </a>
        </article>
      </section>
      <section className="panel activity-log-panel">
        <div className="panel-title">
          <h3>Actividad reciente</h3>
        </div>
        <div className="activity-log-list">
          {summary.activities.length === 0 && <p className="empty-state">Todavía no hay actividad registrada.</p>}
          {summary.activities.map((activity, index) => (
            <div className="activity-log-row" key={activity.id ?? `${activity.action}-${activity.loggedAt}-${activity.actorName}-${index}`}>
              <span className="avatar tiny-avatar">{activity.actorName.slice(0, 2).toUpperCase()}</span>
              <div>
                <strong>{activity.actorName}</strong>
                <p>{activity.description}</p>
              </div>
              <small>{formatDateTime(activity.loggedAt)}</small>
            </div>
          ))}
        </div>
      </section>
    </>
  )
}

function BillingWindowBanner({ billingWindow }: { billingWindow: DashboardSummary['billingWindow'] }) {
  if (!billingWindow.periodStart || !billingWindow.periodEnd) {
    return null
  }

  return (
    <section className={billingWindow.isOverdue ? 'panel billing-window-banner is-overdue' : 'panel billing-window-banner'}>
      <div className="billing-window-banner__head">
        <span>Periodo de cobro del mes</span>
        {billingWindow.isOverdue && <span className="badge danger">Vencido</span>}
      </div>
      <strong className="billing-window-banner__range">
        {formatDateLong(billingWindow.periodStart)} &ndash; {formatDateLong(billingWindow.periodEnd)}
      </strong>
      <p>
        {billingWindow.isOverdue
          ? `Las facturas sin pagar después de esta fecha tienen un recargo por mora de ${formatCurrency(billingWindow.lateFee)}.`
          : `Pague antes del día ${billingWindow.dueDay} para evitar el recargo por mora de ${formatCurrency(billingWindow.lateFee)}.`}
      </p>
    </section>
  )
}

function DashboardSkeleton() {
  return (
    <>
      <section className="stat-grid three">
        <div className="skeleton-card" />
        <div className="skeleton-card" />
        <div className="skeleton-card" />
      </section>
      <section className="dashboard-grid">
        <div className="skeleton-panel" />
        <div className="skeleton-panel" />
      </section>
    </>
  )
}

function DashboardError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <section className="error-panel">
      <div>
        <strong>No se pudieron cargar los datos del inicio</strong>
        <p>{message}. Verifique que el servidor (backend) esté encendido.</p>
      </div>
      <button className="ghost" onClick={onRetry}>Reintentar</button>
    </section>
  )
}

const formatCurrency = formatMoney
const formatDateLong = formatLongDate
