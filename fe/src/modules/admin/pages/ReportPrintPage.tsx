import { useEffect, useMemo } from 'react'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import type { SetPage } from '../../../types'
import { readPrintReport } from '../services/reportPrintState'
import { formatMoney } from '../../../utils/locale'

export function ReportPrintPage({ notify, setPage }: { notify: (message: string) => void; setPage: SetPage }) {
  const report = useMemo(() => readPrintReport(), [])

  useEffect(() => {
    if (!report) return
    const timer = window.setTimeout(() => window.print(), 120)
    return () => window.clearTimeout(timer)
  }, [report])

  function handlePrint() {
    if (!report) {
      notify('No hay un informe listo para imprimir.')
      return
    }
    window.print()
  }

  if (!report) {
    return (
      <>
        <PageHeader title="Imprimir informe" />
        <section className="panel empty-state">
          <span className="stat-icon"><Icon name="receipt" /></span>
          <h3>No hay un informe para imprimir</h3>
          <p>Vuelva a Informe mensual, elija el periodo y pulse "Imprimir informe".</p>
          <button className="primary small" onClick={() => setPage('reports')}>Volver al informe</button>
        </section>
      </>
    )
  }

  // Reports saved before the letterhead became configurable have no header.
  const header = report.header ?? { city: '', orgLine1: '', orgLine2: '', orgName: 'Acueducto comunitario', signatoryName: '', signatoryTitle: '' }
  const totalDebit = report.rows.reduce((total, row) => total + row.debit, 0)
  const totalCredit = report.rows.reduce((total, row) => total + row.credit, 0)

  return (
    <>
      <PageHeader
        action={(
          <div className="button-group">
            <button className="ghost" onClick={() => setPage('reports')}>
              <Icon name="back" />
              Kembali
            </button>
            <button className="primary" onClick={handlePrint}>
              <Icon name="print" />
              Imprimir ahora
            </button>
          </div>
        )}
        subtitle="Formato oficial del informe, tamaño carta/A4."
        title="Imprimir informe"
      />

      <section className="report-print-pages">
        <article className="report-print-page">
          <header className="report-print-header">
            <h1>{header.orgName.toUpperCase()}</h1>
            {header.orgLine1 && <p>{header.orgLine1}</p>}
            {header.orgLine2 && <p>{header.orgLine2}</p>}
            {header.city && <p>{header.city}</p>}
          </header>

          <div className="report-print-title">
            <h2>INFORME FINANCIERO Y OPERATIVO</h2>
            <h2>PERIODO {report.periodLabel.toUpperCase()}</h2>
          </div>

          <p className="report-print-intro">
            Con base en los registros administrativos y financieros de {header.orgName}, se presenta el detalle del periodo:
          </p>

          <table className="report-print-table">
            <thead>
              <tr>
                <th>No</th>
                <th>Fecha</th>
                <th>Tipo</th>
                <th>Descripción</th>
                <th>Débito ($)</th>
                <th>Crédito ($)</th>
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row, index) => (
                <tr key={`${row.date}-${row.description}-${index}`}>
                  <td>{index + 1}</td>
                  <td>{row.date}</td>
                  <td>{row.type}</td>
                  <td className="report-print-table__desc">{row.description}</td>
                  <td>{row.debit > 0 ? formatMoney(row.debit) : '-'}</td>
                  <td>{row.credit > 0 ? formatMoney(row.credit) : '-'}</td>
                </tr>
              ))}
              <tr className="report-print-table__total">
                <td colSpan={4}>TOTAL</td>
                <td>{formatMoney(totalDebit)}</td>
                <td>{formatMoney(totalCredit)}</td>
              </tr>
            </tbody>
          </table>

          <p className="report-print-balance">
            <strong>Saldo final:</strong> {formatMoney(report.closingBalance)}
            <span> — Saldo inicial del periodo: {formatMoney(report.openingBalance)}</span>
          </p>

          {report.discrepancyTotal !== 0 && (
            <p className="report-print-balance">
              <strong>Diferencias en entregas:</strong> {formatMoney(report.discrepancyTotal)} en {report.verifiedDepositCount} entregas verificadas del periodo.
            </p>
          )}

          <p className="report-print-closing">
            Se expide el presente informe para los fines pertinentes.
          </p>

          <div className="report-print-signatures">
            <div className="report-print-signature">
              <p>Revisó,</p>
              <p>Fiscal / Revisor</p>
              <div className="report-print-signature__space" />
              <p>( ........................................ )</p>
            </div>
            <div className="report-print-signature">
              <p>{report.printedDateLabel}</p>
              <p>{header.signatoryTitle || 'Representante legal'}</p>
              <div className="report-print-signature__space" />
              <p>{header.signatoryName ? header.signatoryName : '( ........................................ )'}</p>
            </div>
          </div>
        </article>
      </section>
    </>
  )
}

