import { useEffect, useEffectEvent, useState } from 'react'
import { Badge } from '../../../components/Badge'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import { StatCard } from '../../../components/StatCard'
import { TableCard } from '../../../components/TableCard'
import { buildPaginationSummary } from '../../../utils/pagination'
import { receiptRepository, type Receipt } from '../../../app/services/receiptRepository'
import { getSystemSettings } from '../services/adminApi'
import { listPeriods } from '../../../app/services/periodRepository'
import type { SetPage } from '../../../types'
import { MONTH_NAMES_ES, formatMoney } from '../../../utils/locale'

type ReceiptsPageProps = {
  notify: (message: string) => void
  setPage: SetPage
}

const MONTHS = MONTH_NAMES_ES
const PRINT_STORAGE_KEY = 'pamsimas-print-receipts'

function toPeriod(year: string, monthName: string) {
  const monthIndex = MONTHS.indexOf(monthName)
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`
}

function currentMonthYear() {
  const now = new Date()
  return { month: MONTHS[now.getMonth()], year: String(now.getFullYear()) }
}

function toPeriodLabel(settings: { activeMonth: string; activeYear: string }) {
  return { month: settings.activeMonth, year: settings.activeYear }
}


export function ReceiptsPage({ notify, setPage }: ReceiptsPageProps) {
  const [initialMonthYear] = useState(currentMonthYear)
  const [month, setMonth] = useState(initialMonthYear.month)
  const [year, setYear] = useState(initialMonthYear.year)
  const [availableYears, setAvailableYears] = useState<string[]>([initialMonthYear.year])

  const period = toPeriod(year, month)
  const [officerOptions, setOfficerOptions] = useState<string[]>([])
  const [officerFilter, setOfficerFilter] = useState('')
  const [appliedOfficer, setAppliedOfficer] = useState('')
  const [receipts, setReceipts] = useState<Receipt[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [pageNumber, setPageNumber] = useState(1)
  const [editingRow, setEditingRow] = useState<Receipt | null>(null)
  const [meterDraft, setMeterDraft] = useState({ current: '', previous: '' })
  const pageSize = 15

  const paginatedRows = receipts.slice((pageNumber - 1) * pageSize, pageNumber * pageSize)
  const selectedRows = receipts.filter((row) => selectedIds.includes(row.customer_id))
  const summaryOfficerLabel = appliedOfficer || 'Todos los lectores'
  const summaryMonthLabel = receipts[0]?.period_label ?? '-'
  // Los impresos también se pueden volver a imprimir (salen iguales a la primera vez).
  const selectableRows = paginatedRows
  const reimpresiones = selectedRows.filter((row) => row.printed).length
  const isAllSelected = selectableRows.length > 0 && selectableRows.every((row) => selectedIds.includes(row.customer_id))

  const loadInitialReceipts = useEffectEvent(() => {
    let active = true
    void Promise.all([receiptRepository.listOfficerNames(), getSystemSettings(), listPeriods()])
      .then(async ([names, settings, periods]) => {
        if (!active) return
        setOfficerOptions(names)
        const selectedOfficer = names[0] ?? ''
        setOfficerFilter(selectedOfficer)
        setAppliedOfficer(selectedOfficer)
        // Default ke periode tagihan aktif, bukan bulan kalender.
        const billingLabel = toPeriodLabel(settings)
        if (MONTHS.includes(billingLabel.month)) {
          setMonth(billingLabel.month)
          setYear(billingLabel.year)
        }
        // Tahun yang muncul di dropdown mengikuti data riil + tahun dari
        // interval Agustus..bulan berjalan, bukan hanya tahun ini kemarin.
        const years = new Set<string>([initialMonthYear.year, billingLabel.year])
        periods.forEach((item) => {
          const split = item.split('-')
          if (split[0] && /^\d{4}$/.test(split[0])) years.add(split[0])
        })
        setAvailableYears(Array.from(years).sort((left, right) => Number(right) - Number(left)))
        const billingPeriod = toPeriod(billingLabel.year, billingLabel.month)
        if (selectedOfficer) setReceipts(await receiptRepository.listReceipts(billingPeriod, selectedOfficer))
      })
      .catch((error) => notify(error instanceof Error ? error.message : 'No se pudieron cargar los lectores.'))

    return () => { active = false }
  })
  useEffect(() => loadInitialReceipts(), [])

  async function applyFilter() {
    if (!officerFilter) {
      notify('Seleccione un lector antes de aplicar el filtro.')
      return
    }

    setAppliedOfficer(officerFilter)
    try {
      setReceipts(await receiptRepository.listReceipts(period, officerFilter))
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudieron cargar los recibos.')
      return
    }
    setSelectedIds([])
    setPageNumber(1)
  }

  function toggleCustomer(customerId: string) {
    setSelectedIds((currentIds) =>
      currentIds.includes(customerId) ? currentIds.filter((item) => item !== customerId) : [...currentIds, customerId],
    )
  }

  function openPrintPreview() {
    if (selectedRows.length === 0) {
      notify('Seleccione al menos un recibo.')
      return
    }

    sessionStorage.setItem(PRINT_STORAGE_KEY, JSON.stringify(selectedRows.map((row) => ({
      address: row.address,
      customerId: row.customer_id,
      customerName: row.customer_name,
      currentMeter: row.current_meter,
      adminFee: row.admin_fee,
      invoice: row.receipt_number,
      month: row.period_label,
      officer: row.officer_name,
      previousMeter: row.previous_meter,
      period: row.period,
      totalAmount: row.total_amount,
      usage: row.usage,
      waterRate: row.water_rate,
      source: row,
    }))))

    notify(reimpresiones > 0
      ? `${selectedIds.length} recibos listos para imprimir (${reimpresiones} ${reimpresiones === 1 ? 'es reimpresión' : 'son reimpresiones'}: salen iguales a la primera vez).`
      : `${selectedIds.length} recibos listos para imprimir.`)
    setPage('receipt-bulk')
  }

  function openMeterEditor(row: Receipt) {
    setEditingRow(row)
    setMeterDraft({ current: String(row.current_meter), previous: String(row.previous_meter) })
  }

  async function saveMeterCorrection() {
    if (!editingRow) return
    try {
      const updated = await receiptRepository.updateReceiptMeter(editingRow.customer_id, editingRow.period, Number(meterDraft.previous), Number(meterDraft.current))
      setReceipts((current) => current.map((row) => row.customer_id === updated.customer_id ? updated : row))
      setEditingRow(null)
      notify('Lectura corregida. El recibo quedó sin imprimir y debe imprimirse de nuevo.')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudo guardar la corrección de la lectura.')
    }
  }

  async function cancelReceipt(row: Receipt) {
    try {
      const updated = await receiptRepository.cancelReceipt(row.id)
      setReceipts((current) => current.map((r) => r.customer_id === updated.customer_id ? updated : r))
      notify('Recibo anulado; vuelve a estado sin imprimir.')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudo anular la impresión.')
    }
  }

  return (
    <>
      <PageHeader
        action={(
          <div className="button-group">
            <button className="primary" disabled={selectedRows.length === 0} onClick={openPrintPreview}>
              <Icon name="print" />
              Preparar impresión
            </button>
          </div>
        )}
        subtitle="Solo aparecen recibos con lectura guardada. Un recibo ya impreso se puede imprimir de nuevo las veces que necesite: sale igual a la primera vez."
        title="Imprimir recibos"
      />

      <section className="filter-bar compact-filter">
        <label>
          Mes
          <select className="input-select compact-select" onChange={(event) => setMonth(event.target.value)} value={month}>
            {MONTHS.map((monthName) => <option key={monthName}>{monthName}</option>)}
          </select>
        </label>
        <label>
          Año
          <select className="input-select compact-select" onChange={(event) => setYear(event.target.value)} value={year}>
            {availableYears.map((yearItem) => <option key={yearItem}>{yearItem}</option>)}
          </select>
        </label>
        <label>
          Lector
          <select className="input-select compact-select" onChange={(event) => setOfficerFilter(event.target.value)} value={officerFilter}>
            <option value="">Seleccione lector</option>
            {officerOptions.map((officer) => <option key={officer}>{officer}</option>)}
          </select>
        </label>
        <button className="primary small" onClick={applyFilter}>Aplicar filtro</button>
      </section>

      <section className="stat-grid three compact-summary-cards">
        <StatCard stat={{ label: 'Total de recibos', value: String(receipts.length) }} />
        <StatCard stat={{ label: 'Mes de impresión', value: summaryMonthLabel }} />
        <StatCard stat={{ label: 'Lector', value: summaryOfficerLabel }} />
      </section>

      {receipts.length === 0 ? (
        <section className="panel empty-state period-empty-state">
          <span className="stat-icon"><Icon name="receipt" /></span>
          <h3>No hay recibos</h3>
          <p>No hay recibos para imprimir de {month} {year} y el lector seleccionado.</p>
        </section>
      ) : (
      <TableCard
        footer={buildPaginationSummary(pageNumber, pageSize, receipts.length, 'recibos')}
        pagination={{ onPageChange: setPageNumber, page: pageNumber, pageSize, total: receipts.length }}
      >
        <thead>
          <tr>
            <th>
              <input
                checked={isAllSelected}
                onChange={() => setSelectedIds((currentIds) => {
                  const pageIds = new Set(selectableRows.map((row) => row.customer_id))
                  if (isAllSelected) return currentIds.filter((id) => !pageIds.has(id))
                  return Array.from(new Set([...currentIds, ...pageIds]))
                })}
                type="checkbox"
              />
            </th>
            <th>N.º recibo</th>
            <th>Suscriptor</th>
            <th>Lectura anterior</th>
            <th>Lectura actual</th>
            <th>Consumo</th>
            <th>Cargo fijo</th>
            <th>Total</th>
            <th>Impresión</th>
            <th>Corregir lectura</th>
          </tr>
        </thead>
        <tbody>
          {paginatedRows.map((row) => (
            <tr key={row.customer_id}>
              <td>
                <input
                  checked={selectedIds.includes(row.customer_id)}
                  onChange={() => toggleCustomer(row.customer_id)}
                  type="checkbox"
                />
              </td>
              <td>{row.receipt_number}</td>
              <td>
                {row.customer_name}
                <small>{row.customer_id}</small>
              </td>
              <td>{row.previous_meter} m3</td>
              <td>{row.current_meter} m3</td>
              <td>{row.usage} m3</td>
              <td>{formatMoney(row.admin_fee)}</td>
              <td><strong>{formatMoney(row.total_amount)}</strong></td>
              <td><Badge status={row.printed ? 'Sudah Dicetak' : 'Belum Dicetak'} /></td>
              <td>
                {row.printed ? (
                  <button className="ghost small danger" onClick={() => void cancelReceipt(row)}><Icon name="close" /> Anular impresión</button>
                ) : (
                  <button className="ghost small" onClick={() => openMeterEditor(row)}><Icon name="edit" /> Corregir lectura</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </TableCard>
      )}

      {selectedIds.length > 0 && (
        <div className="selection-bar">
          <strong>{selectedIds.length} recibos seleccionados</strong>
          <span>{reimpresiones > 0 ? `${reimpresiones} ya impreso${reimpresiones === 1 ? '' : 's'}: se reimprime${reimpresiones === 1 ? '' : 'n'} igual` : 'Listo para imprimir'}</span>
          <button className="primary" onClick={openPrintPreview}>Preparar {selectedIds.length} recibos</button>
        </div>
      )}

      {editingRow && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal meter-correction-modal">
            <div className="modal-head"><div><h2>Corrección de lectura</h2><p>{editingRow.customer_name} - {editingRow.receipt_number}</p></div><button className="icon-btn" onClick={() => setEditingRow(null)}><Icon name="close" /></button></div>
            <div className="modal-grid">
              <label>Lectura anterior<input min="0" onChange={(event) => setMeterDraft((current) => ({ ...current, previous: event.target.value }))} type="number" value={meterDraft.previous} /></label>
              <label>Lectura actual<input min="0" onChange={(event) => setMeterDraft((current) => ({ ...current, current: event.target.value }))} type="number" value={meterDraft.current} /></label>
            </div>
            <p className="helper">Escriba la lectura correcta. El consumo y el total se recalculan y el recibo debe imprimirse de nuevo.</p>
            <div className="modal-foot"><button className="ghost" onClick={() => setEditingRow(null)}>Cancelar</button><button className="primary" onClick={saveMeterCorrection}>Guardar corrección</button></div>
          </section>
        </div>
      )}
    </>
  )
}

