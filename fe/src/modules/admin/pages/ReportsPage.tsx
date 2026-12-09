import { useEffect, useMemo, useState } from 'react'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import { StatCard } from '../../../components/StatCard'
import { TableCard } from '../../../components/TableCard'
import { financeRepository, type MonthlyReport } from '../../../app/services/financeRepository'
import { downloadPdfReport, downloadWordReport, type ReportRow } from '../services/reportExport'
import { writePrintReport, type ReportHeader } from '../services/reportPrintState'
import { getSystemSettings } from '../services/adminApi'
import { listPeriods } from '../../../app/services/periodRepository'
import { currentPeriod, parsePeriod, toPeriodValue } from '../../../utils/periods'
import type { SetPage } from '../../../types'
import { MONTH_NAMES_ES, formatDate, formatLongDate, formatMoney } from '../../../utils/locale'

const MONTHS = MONTH_NAMES_ES

function toPeriod(year: string, monthName: string) {
  const monthIndex = MONTHS.indexOf(monthName)
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`
}

async function aggregateReports(periods: string[]) {
  const reports = await Promise.all(periods.map((period) => financeRepository.getMonthlyReport(period)))
  return {
    closing_balance: reports.at(-1)?.closing_balance ?? 0,
    discrepancy_total: reports.reduce((total, report) => total + report.discrepancy_total, 0),
    expense_rows: reports.flatMap((report) => report.expense_rows),
    expense_total: reports.reduce((total, report) => total + report.expense_total, 0),
    income_rows: reports.flatMap((report) => report.income_rows),
    income_total: reports.reduce((total, report) => total + report.income_total, 0),
    opening_balance: reports[0]?.opening_balance ?? 0,
    verified_deposit_count: reports.reduce((total, report) => total + report.verified_deposit_count, 0),
  }
}

const EMPTY_REPORT: Omit<MonthlyReport, 'period'> = {
  closing_balance: 0,
  discrepancy_total: 0,
  expense_rows: [],
  expense_total: 0,
  income_rows: [],
  income_total: 0,
  opening_balance: 0,
  verified_deposit_count: 0,
}

export function ReportsPage({ notify, setPage }: { notify: (message: string) => void; setPage: SetPage }) {
  const [availablePeriods, setAvailablePeriods] = useState<string[]>([])
  const [month, setMonth] = useState(() => formatMonth(currentPeriod()))
  const [year, setYear] = useState(() => String(new Date().getFullYear()))
  const [report, setReport] = useState(EMPTY_REPORT)
  // Mientras llegan los movimientos no se exporta ni se imprime: antes, pulsar «PDF» en ese
  // momento respondía «No hay movimientos» aunque sí los hubiera.
  const [cargadoPara, setCargadoPara] = useState('')
  const [header, setHeader] = useState<ReportHeader>({ city: '', orgLine1: '', orgLine2: '', orgName: 'Acueducto comunitario', signatoryName: '', signatoryTitle: '' })

  useEffect(() => {
    // Letterhead comes from Ajustes (same data as the printed receipt).
    void getSystemSettings().then((settings) => setHeader({
      city: settings.receiptLayout.city,
      orgLine1: settings.receiptLayout.orgLine1,
      orgLine2: settings.receiptLayout.orgLine2,
      orgName: settings.receiptLayout.orgName,
      signatoryName: settings.signatoryName,
      signatoryTitle: settings.signatoryTitle,
    })).catch(() => undefined)
  }, [])

  useEffect(() => {
    let active = true
    void listPeriods()
      .then((periods) => {
        if (!active) return
        setAvailablePeriods(periods)
        // Default melihat periode terbaru yang punya data (bukan hardcode Agustus).
        const latest = periods[0]
        if (latest) {
          const current = currentPeriod()
          const target = latest <= current ? latest : current
          const parsed = parsePeriod(target)
          if (parsed) {
            setMonth(formatMonth(toPeriodValue(parsed)))
            setYear(String(parsed.getFullYear()))
          }
        }
      })
      .catch(() => { /* tetap pakai default bulan/tahun berjalan. */ })
    return () => { active = false }
  }, [])

  const periodLabel = `${month} ${year}`
  const requestedPeriods = useMemo(() => [toPeriod(year, month)], [month, year])

  useEffect(() => {
    let active = true
    const clave = requestedPeriods.join(',')
    void aggregateReports(requestedPeriods)
      .then((nextReport) => { if (active) setReport(nextReport) })
      .catch((error) => { if (active) notify(error instanceof Error ? error.message : 'No se pudo cargar el informe.') })
      .finally(() => { if (active) setCargadoPara(clave) })

    return () => { active = false }
  }, [notify, requestedPeriods])

  const isLoading = cargadoPara !== requestedPeriods.join(',')
  const hasReportRows = report.income_rows.length > 0 || report.expense_rows.length > 0

  const combinedRows = useMemo(() => {
    const isClosingNegative = report.closing_balance < 0

    return [
      ...report.income_rows.map((row) => ({ date: formatDate(row.date), description: row.description, expense: '-', income: formatMoney(row.amount), kind: 'transaction' as const, type: 'Ingreso' })),
      ...report.expense_rows.map((row) => ({ date: formatDate(row.date), description: row.description, expense: formatMoney(row.amount), income: '-', kind: 'transaction' as const, type: 'Gasto' })),
      {
        expense: report.expense_total > 0 ? formatMoney(report.expense_total) : '-',
        income: report.income_total > 0 ? formatMoney(report.income_total) : '-',
        kind: 'total' as const,
        label: 'TOTAL MOVIMIENTOS',
      },
      {
        expense: isClosingNegative ? formatMoney(Math.abs(report.closing_balance)) : '-',
        income: isClosingNegative ? '-' : formatMoney(report.closing_balance),
        kind: 'total' as const,
        label: 'Saldo final',
      },
    ]
  }, [report])
  const exportRows: ReportRow[] = [
    ['Fecha', 'Tipo', 'Descripción', 'Ingresos ($)', 'Gastos ($)'],
    ...combinedRows.map((row) => row.kind === 'total'
      ? [{ colSpan: 3, content: row.label }, row.income, row.expense]
      : [row.date, row.type, row.description, row.income, row.expense]),
  ]

  function downloadReport(kind: 'pdf' | 'word') {
    if (!hasReportRows) {
      notify(`No hay movimientos en ${periodLabel}; no hay nada para descargar.`)
      return
    }

    const payload = { fileName: `reporte-${month.toLowerCase()}-${year}.${kind === 'pdf' ? 'pdf' : 'doc'}`, header, meta: [header.orgName, `Periodo: ${periodLabel}`], rows: exportRows, title: 'Informe financiero y operativo' }

    if (kind === 'pdf') {
      void downloadPdfReport(payload)
        .then(() => notify('Informe PDF generado.'))
        .catch(() => notify('No se pudo generar el PDF. Intente de nuevo o use «Imprimir informe».'))
    } else {
      downloadWordReport(payload)
      notify('Informe Word generado.')
    }
  }

  function printFormalReport() {
    writePrintReport({
      closingBalance: report.closing_balance,
      discrepancyTotal: report.discrepancy_total,
      header,
      openingBalance: report.opening_balance,
      periodLabel,
      printedDateLabel: `${header.city ? `${header.city}, ` : ''}${formatLongDate(new Date())}`,
      rows: [
        ...report.income_rows.map((row) => ({ credit: row.amount, date: formatDate(row.date), debit: 0, description: row.description, type: 'Crédito' as const })),
        ...report.expense_rows.map((row) => ({ credit: 0, date: formatDate(row.date), debit: row.amount, description: row.description, type: 'Débito' as const })),
      ],
      verifiedDepositCount: report.verified_deposit_count,
    })
    setPage('report-print')
  }

  return (
    <>
      <PageHeader
        action={(
          <div className="button-group">
            <button className="ghost" disabled={isLoading} onClick={printFormalReport}><Icon name="print" />Imprimir informe</button>
            <button className="ghost" disabled={isLoading} onClick={() => downloadReport('pdf')}><Icon name="download" />PDF</button>
            <button className="primary" disabled={isLoading} onClick={() => downloadReport('word')}><Icon name="download" />Word</button>
          </div>
        )}
        title="Informe mensual"
      />
      <section className="filter-bar compact-filter">
        <select className="input-select compact-select" onChange={(event) => setMonth(event.target.value)} value={month}>
          {MONTHS.map((monthName) => <option key={monthName}>{monthName}</option>)}
        </select>
        <select className="input-select compact-select" onChange={(event) => setYear(event.target.value)} value={year}>
          {availablePeriodYears(availablePeriods).map((yearItem) => <option key={yearItem}>{yearItem}</option>)}
        </select>
        <button className="primary small" onClick={() => notify(`Filtro aplicado: ${periodLabel}.`)}>Aplicar filtro</button>
      </section>
      <section className="stat-grid four compact-summary-cards">
        <StatCard stat={{ label: 'Saldo inicial', value: formatMoney(report.opening_balance) }} />
        <StatCard stat={{ label: 'Total ingresos', value: formatMoney(report.income_total), tone: 'green' }} />
        <StatCard stat={{ label: 'Total gastos', value: formatMoney(report.expense_total), tone: 'red' }} />
        <StatCard stat={{ label: 'Saldo final', value: formatMoney(report.closing_balance), tone: 'blue' }} />
      </section>
      {report.discrepancy_total !== 0 && (
        <section className="error-panel compact-error">
          <strong>Atención</strong>
          <p>Diferencia total en entregas verificadas del periodo: {formatMoney(report.discrepancy_total)} en {report.verified_deposit_count} entregas.</p>
        </section>
      )}
      {isLoading ? (
        <section className="panel empty-state period-empty-state" role="status">
          <h3>Cargando el informe de {periodLabel}…</h3>
        </section>
      ) : !hasReportRows ? (
        <section className="panel empty-state period-empty-state">
          <h3>No hay datos para el informe</h3>
          <p>No hay movimientos en {periodLabel}.</p>
        </section>
      ) : (
        <TableCard title="Movimientos de ingresos y gastos">
          <thead><tr><th>Fecha</th><th>Tipo</th><th>Descripción</th><th>Ingresos</th><th>Gastos</th></tr></thead>
          <tbody>
            {combinedRows.map((row, index) => row.kind === 'total' ? (
              <tr className="mutation-total-row" key={`total-${row.label}-${index}`}>
                <td colSpan={3}>{row.label}</td>
                <td className={row.income !== '-' ? 'text-credit' : undefined}>{row.income}</td>
                <td className={row.expense !== '-' ? 'text-debit' : undefined}>{row.expense}</td>
              </tr>
            ) : (
              <tr key={`${row.date}-${row.description}-${index}`}>
                <td>{row.date}</td>
                <td>{row.type}</td>
                <td>{row.description}</td>
                <td className={row.income !== '-' ? 'text-credit' : undefined}>{row.income}</td>
                <td className={row.expense !== '-' ? 'text-debit' : undefined}>{row.expense}</td>
              </tr>
            ))}
          </tbody>
        </TableCard>
      )}
    </>
  )
}



/** Años disponibles en el filtro del informe: los de los datos reales más el año actual. */
function availablePeriodYears(periods: string[]): string[] {
  const years = new Set<string>([String(new Date().getFullYear())])
  periods.forEach((period) => {
    const split = period.split('-')
    if (split[0] && /^\d{4}$/.test(split[0])) years.add(split[0])
  })
  return Array.from(years).sort((left, right) => Number(right) - Number(left))
}

function formatMonth(period: string) {
  const date = parsePeriod(period)
  return date ? MONTHS[date.getMonth()] : MONTHS[new Date().getMonth()]
}
