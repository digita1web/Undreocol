import { useEffect, useMemo, useState } from 'react'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import { appEnvironment } from '../../../app/config/environment'
import { receiptRepository, type Receipt } from '../../../app/services/receiptRepository'
import { DEFAULT_RECEIPT_LAYOUT, formatReceiptMoney, getSystemSettings, receiptAccent, renderReceiptNote, type ReceiptLayout } from '../services/adminApi'
import type { SetPage } from '../../../types'
import genericLogo from '../../../assets/logo-undreocol.png'

// Must match ReceiptBatchService::SLOTS_PER_PAGE on the backend — the batch's
// page_count/slots_per_page are computed there, so a mismatch here means the
// physical printed sheets don't match what the batch record says was printed.
const PRINT_STORAGE_KEY = 'pamsimas-print-receipts'

type PrintReceipt = {
  address: string
  customerId: string
  customerName: string
  invoice: string
  month: string
  officer: string
  previousMeter: number
  currentMeter: number
  usage: number
  waterRate: number
  adminFee: number
  totalAmount: number
  period: string
  source: Receipt
}

export function ReceiptBulkPage({ notify, setPage }: { notify: (message: string) => void; setPage: SetPage }) {
  const receipts = useMemo(() => readPrintReceipts(), [])
  const officerLabel = receipts[0]?.officer ?? '-'
  const monthLabel = getMonthLabel(receipts)
  const [isPrinted, setIsPrinted] = useState(false)
  const [isPrinting, setIsPrinting] = useState(false)
  const [dueDay, setDueDay] = useState(25)
  const [lateFee, setLateFee] = useState(2000)
  const [signatoryName, setSignatoryName] = useState('')
  const [signatoryTitle, setSignatoryTitle] = useState('')
  const [layout, setLayout] = useState<ReceiptLayout>(DEFAULT_RECEIPT_LAYOUT)
  // Facturas por hoja elegidas en Ajustes (1, 2 o 4); el servidor usa el mismo dato al imprimir.
  const perPage = layout.perPage
  const pages = useMemo(() => chunkReceipts(receipts, perPage), [receipts, perPage])
  const [logoUrl, setLogoUrl] = useState('')

  useEffect(() => {
    void getSystemSettings().then((settings) => {
      setDueDay(Number(settings.dueDate) || 25)
      setLateFee(Number(settings.lateFee) || 2000)
      setSignatoryName(settings.signatoryName)
      setSignatoryTitle(settings.signatoryTitle)
      setLayout(settings.receiptLayout)
      setLogoUrl(settings.receiptLogoUrl)
    }).catch(() => undefined)
  }, [])

  // Kwitansi is rendered server-side straight from a Blade view via dompdf
  // (pure PHP, no external process — see ReceiptPdfService on the backend)
  // and handed back as a real PDF file, so it renders identically regardless
  // of the officer's browser, OS, or printer. The preview below stays on
  // screen only as a reference — it's not what gets printed. Mock mode has
  // no backend to render that PDF at all, so it intentionally falls back to
  // window.print() of this preview; in real mode, a missing PDF means
  // generation genuinely failed and must be surfaced, not silently
  // downgraded to that same fallback (which is known to be unreliable —
  // blank pages / wrong paper size on some print pipelines).
  async function handlePrint() {
    if (receipts.length === 0) {
      notify('No hay recibos listos para imprimir.')
      return
    }

    const period = receipts[0]?.period
    if (!period) return

    setIsPrinting(true)
    try {
      const { batchId } = await receiptRepository.markPrinted(receipts.map((receipt) => receipt.source), period)
      setIsPrinted(true)

      if (batchId) {
        // The PDF endpoint requires the same Bearer-token auth as every
        // other API call, so it's fetched as a blob (not window.open'd
        // directly at the API URL, which can't carry that header) and
        // opened from an in-memory object URL instead.
        const blob = await receiptRepository.downloadBatchPdf(batchId)
        const objectUrl = URL.createObjectURL(blob)
        window.open(objectUrl, '_blank', 'noopener')
        notify(`${receipts.length} recibos impresos. El PDF se abrió en una pestaña nueva.`)
      } else if (appEnvironment.useMockApi) {
        window.print()
        notify(`${receipts.length} recibos marcados como impresos.`)
      } else {
        notify('Los recibos quedaron marcados como impresos, pero el servidor no pudo generar el PDF. Intente imprimir de nuevo desde la lista o contacte soporte técnico.')
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudieron imprimir los recibos.')
    } finally {
      setIsPrinting(false)
    }
  }

  return (
    <>
      <PageHeader
        action={(
          <div className="button-group">
            <button className="ghost" onClick={() => setPage('receipts')}>
              <Icon name="back" />
              Volver
            </button>
            <button className="primary" disabled={receipts.length === 0 || isPrinting || isPrinted} onClick={handlePrint}>
              <Icon name="print" />
              {isPrinting ? 'Generando PDF...' : isPrinted ? 'Impreso' : 'Imprimir ahora'}
            </button>
          </div>
        )}
        subtitle="Revise lecturas y valores. El PDF se genera en el servidor y se abre en una pestaña nueva para imprimir."
        title="Imprimir recibos"
      />

      {receipts.length === 0 ? (
        <section className="panel empty-state">
          <span className="stat-icon"><Icon name="receipt" /></span>
          <h3>No hay nada para imprimir</h3>
          <p>Vuelva a la lista de recibos, seleccione facturas del mismo lector e imprima.</p>
          <button className="primary small" onClick={() => setPage('receipts')}>Volver a la lista</button>
        </section>
      ) : (
        <>
          <section className="receipt-batch-summary panel">
            <div className="receipt-batch-summary__item">
              <span>Total de recibos</span>
              <strong>{receipts.length}</strong>
            </div>
            <div className="receipt-batch-summary__item">
              <span>Lector</span>
              <strong>{officerLabel}</strong>
            </div>
            <div className="receipt-batch-summary__item">
              <span>Mes de impresión</span>
              <strong>{monthLabel}</strong>
            </div>
            <div className="receipt-batch-summary__item">
              <span>Hojas</span>
              <strong>{pages.length}</strong>
            </div>
          </section>

          <section className="receipt-print-pages" aria-label="Recibos listos para imprimir">
            {pages.map((pageReceipts, pageIndex) => (
              <article className={`receipt-print-page por-hoja-${perPage}`} key={`page-${pageIndex}`}>
                {padToPage(pageReceipts, perPage).map((receipt, slotIndex) => (
                  receipt ? (
                    <ReceiptSlip
                      address={receipt.address}
                      adminFee={receipt.adminFee}
                      currentMeter={receipt.currentMeter}
                      customerCode={receipt.customerId}
                      customerName={receipt.customerName}
                      dueDay={dueDay}
                      invoice={receipt.invoice}
                      period={receipt.period}
                      key={receipt.invoice}
                      lateFee={lateFee}
                      layout={layout}
                      logoUrl={logoUrl || genericLogo}
                      month={receipt.month}
                      previousMeter={receipt.previousMeter}
                      signatoryName={signatoryName}
                      signatoryTitle={signatoryTitle}
                      totalAmount={receipt.totalAmount}
                      usage={receipt.usage}
                      waterRate={receipt.waterRate}
                    />
                  ) : (
                    <div className="receipt-slip receipt-slip--empty" aria-hidden="true" key={`empty-${pageIndex}-${slotIndex}`} />
                  )
                ))}
              </article>
            ))}
          </section>

        </>
      )}
    </>
  )
}

const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']

/** Fecha límite: el día de vencimiento dentro del mes del periodo (igual que ReceiptBatchService::dueDate). */
function dueDateLabel(period: string, dueDay: number) {
  const [year, month] = period.split('-').map(Number)
  if (!year || !month) return ''
  const day = Math.min(Math.max(dueDay, 1), new Date(year, month, 0).getDate())
  return `${day} ${MESES[month - 1]} ${year}`
}

function todayLabel() {
  const d = new Date()
  return `${String(d.getDate()).padStart(2, '0')} ${MESES[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`
}

/** Plantilla V2 de la factura: la misma estructura que be/resources/views/receipts/_factura.blade.php. */
function ReceiptSlip({
  address,
  adminFee,
  currentMeter,
  customerCode,
  customerName,
  dueDay,
  invoice,
  lateFee,
  layout,
  logoUrl,
  month,
  period,
  previousMeter,
  signatoryName,
  signatoryTitle,
  totalAmount,
  usage,
  waterRate,
}: {
  address: string
  adminFee: number
  currentMeter: number
  customerCode: string
  customerName: string
  dueDay: number
  invoice: string
  lateFee: number
  layout: ReceiptLayout
  logoUrl: string
  month: string
  period: string
  previousMeter: number
  signatoryName: string
  signatoryTitle: string
  totalAmount: number
  usage: number
  waterRate: number
}) {
  const color = receiptAccent(layout)
  const money = (value: number) => formatReceiptMoney(value, layout)
  const subtitle = [layout.orgLine2, layout.orgPhone ? `Tel. ${layout.orgPhone}` : ''].filter(Boolean).join('  ·  ')
  const contact = [layout.orgEmail, layout.orgWeb].filter(Boolean).join('  ·  ')
  const reference = [invoice.replace(/^REC-/, ''), customerCode].filter(Boolean).join('-')
  return (
    <article className="receipt-slip factura">
      <header className="factura-cab">
        <img alt={`Logo ${layout.orgName}`} className="factura-logo" src={logoUrl} />
        <div className="factura-org">
          <strong>{layout.orgName}</strong>
          {layout.orgLine1 && <span>{layout.orgLine1}</span>}
          {subtitle && <span>{subtitle}</span>}
        </div>
        <div className="factura-doc">
          <b style={{ color }}>FACTURA</b>
          <strong>N.º {invoice}</strong>
          <span>{todayLabel()}</span>
        </div>
      </header>
      <div className="factura-caja factura-usuario">
        <div className="tinte"><small style={{ color }}>Usuario</small><strong>{customerName.toUpperCase()}</strong></div>
        <div className="tinte"><small style={{ color }}>Código</small><strong>{customerCode}</strong></div>
        <div><small>Dirección</small><span>{address}</span></div>
        <div><small>Periodo</small><span>{month.toUpperCase()}</span></div>
      </div>
      <div className="factura-caja factura-lecturas">
        <div><small>Lectura anterior</small><strong>{previousMeter} m³</strong></div>
        <div><small>Lectura actual</small><strong>{currentMeter} m³</strong></div>
        <div><small>Consumo</small><strong className="factura-consumo" style={{ color }}>{usage} m³</strong></div>
      </div>
      <div className="factura-caja factura-conceptos">
        <span>Consumo de acueducto <em>({usage} m³ × {money(waterRate)})</em></span><b>{money(Math.max(totalAmount - adminFee, 0))}</b>
        <span>{layout.fixedFeeLabel}</span><b>{money(adminFee)}</b>
      </div>
      <div className="factura-total" style={{ background: color }}><span>TOTAL A PAGAR</span><b>{money(totalAmount)}</b></div>
      <div className="factura-caja factura-pie">
        <div><small>Fecha límite de pago</small><strong style={{ color }}>{dueDateLabel(period, dueDay)}</strong></div>
        <div><small>Referencia</small><strong>{reference}</strong></div>
        <div className="factura-sello"><span>{layout.stampLabel || 'Sello'}{signatoryName ? ` · ${signatoryName}` : ''}{signatoryTitle ? ` (${signatoryTitle})` : ''}</span></div>
      </div>
      {layout.notes.length > 0 && (
        <ol className="factura-notas">
          {layout.notes.map((note, index) => <li key={index}>{renderReceiptNote(note, dueDay, lateFee, layout)}</li>)}
        </ol>
      )}
      {contact && <p className="factura-contacto">Contacto: {contact}</p>}
    </article>
  )
}

function readPrintReceipts() {
  try {
    const raw = sessionStorage.getItem(PRINT_STORAGE_KEY)
    return raw ? (JSON.parse(raw) as PrintReceipt[]) : []
  } catch {
    return []
  }
}

function chunkReceipts(receipts: PrintReceipt[], size: number) {
  const chunks: PrintReceipt[][] = []

  for (let index = 0; index < receipts.length; index += size) {
    chunks.push(receipts.slice(index, index + size))
  }

  return chunks
}

function padToPage(receipts: PrintReceipt[], perPage: number) {
  return Array.from({ length: perPage }, (_, index) => receipts[index] ?? null)
}

function getMonthLabel(receipts: PrintReceipt[]) {
  if (receipts.length === 0) {
    return '-'
  }

  const uniqueMonths = Array.from(new Set(receipts.map((receipt) => receipt.month)))
  return uniqueMonths.length === 1 ? uniqueMonths[0] ?? '-' : 'Varios meses'
}
