import { useEffect, useEffectEvent, useState, type FormEvent, useRef } from 'react'
import { Badge } from '../../../components/Badge'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import { StatCard } from '../../../components/StatCard'
import { TableCard } from '../../../components/TableCard'
import { currentPeriod, formatPeriodLabel } from '../../../utils/periods'
import { formatDateTime, formatMoney, formatPeriod, todayInColombia } from '../../../utils/locale'
import {
  listOfficePayments,
  openPaymentProof,
  registerOfficePayment,
  searchPayableBills,
  voidOfficePayment,
  type OfficePayment,
  type PayableBill,
  type PaymentMethodCode,
  type PaymentMethodOption,
} from '../services/paymentsApi'

const PROOF_MAX_BYTES = 2 * 1024 * 1024
const PROOF_TYPES = ['image/jpeg', 'image/png', 'application/pdf']

/** Hoy en Colombia (aunque el reloj de Windows esté en otra zona). */
const todayIso = () => todayInColombia()

/**
 * Office cash desk: the subscriber pays by Nequi, Daviplata or bank transfer
 * (cash if enabled) at the office, and the admin registers it here.
 */
export function PaymentsPage({ notify }: { notify: (message: string) => void }) {
  const [search, setSearch] = useState('')
  const [bills, setBills] = useState<PayableBill[]>([])
  const [methods, setMethods] = useState<PaymentMethodOption[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [selected, setSelected] = useState<PayableBill | null>(null)
  const [period, setPeriod] = useState(currentPeriod())
  const [payments, setPayments] = useState<OfficePayment[]>([])
  const [summary, setSummary] = useState<Record<string, number>>({})
  const [reloadKey, setReloadKey] = useState(0)
  const notifyEvent = useEffectEvent(notify)

  const enabledMethods = methods.filter((method) => method.enabled)

  // Cada consulta lleva un número; solo se muestra la respuesta de la ÚLTIMA. Así, si la lista
  // inicial llega tarde (PC lento), no reemplaza la búsqueda del administrador y no se registra
  // un pago en la fila de otro suscriptor.
  const ultimaConsulta = useRef(0)

  async function runSearch(event?: FormEvent) {
    event?.preventDefault()
    const numero = ++ultimaConsulta.current
    setIsSearching(true)
    try {
      const result = await searchPayableBills(search)
      if (numero !== ultimaConsulta.current) return
      setBills(result.bills)
      setMethods(result.methods)
      if (result.bills.length === 0) notify('No hay facturas pendientes con ese criterio.')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudo buscar.')
    } finally {
      setIsSearching(false)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    // Load the method list (and the oldest pending bills) on entry.
    const numero = ++ultimaConsulta.current
    void searchPayableBills('', controller.signal).then((result) => {
      setMethods(result.methods)
      if (numero !== ultimaConsulta.current) return   // el administrador ya buscó: se respeta su búsqueda
      setBills(result.bills)
    }).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'AbortError') return
      notifyEvent(error instanceof Error ? error.message : 'No se pudieron cargar las facturas pendientes.')
    })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void listOfficePayments(period, controller.signal).then((result) => {
      setPayments(result.payments)
      setSummary(result.summary)
    }).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'AbortError') return
      notifyEvent(error instanceof Error ? error.message : 'No se pudieron cargar los pagos.')
    })
    return () => controller.abort()
  }, [period, reloadKey])

  async function voidPayment(payment: OfficePayment) {
    const reason = window.prompt(`¿Por qué anula el pago de ${payment.customerName} por ${formatMoney(payment.amount)}?\n(La factura vuelve a quedar pendiente.)`)
    if (reason === null) return
    if (reason.trim().length < 5) {
      notify('Escriba un motivo de al menos 5 caracteres.')
      return
    }
    try {
      await voidOfficePayment(payment.id, reason.trim())
      notify('Pago anulado; la factura vuelve a estar pendiente.')
      setReloadKey((key) => key + 1)
      void runSearch()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudo anular el pago.')
    }
  }

  const totalMonth = Object.values(summary).reduce((total, value) => total + value, 0)

  return (
    <>
      <PageHeader subtitle="Pagos recibidos en la oficina por Nequi, Daviplata o transferencia bancaria." title="Registrar pagos" />

      <section className="panel">
        <form className="filter-bar" onSubmit={(event) => void runSearch(event)}>
          <label className="search-field">
            <Icon name="search" />
            <input onChange={(event) => setSearch(event.target.value)} placeholder="Buscar suscriptor por código, nombre o dirección..." value={search} />
          </label>
          <button className="primary small" disabled={isSearching} type="submit">{isSearching ? 'Buscando...' : 'Buscar'}</button>
        </form>
        {enabledMethods.length > 0 && (
          <p className="setting-card-note">Medios activos: {enabledMethods.map((method) => method.label).join(', ')}. Se cambian en Ajustes.</p>
        )}
      </section>

      <TableCard title="Facturas pendientes de pago">
          <thead>
            <tr><th>Código</th><th>Suscriptor</th><th>Periodo</th><th>Consumo</th><th>Valor</th><th>Recargo</th><th>A pagar hoy</th><th>Recibo</th><th>Acción</th></tr>
          </thead>
          <tbody>
            {bills.length === 0 && <tr><td colSpan={9}>No hay facturas pendientes.</td></tr>}
            {bills.map((bill) => (
              <tr key={bill.billId}>
                <td>{bill.customerCode}</td>
                <td>{bill.customerName}<br /><small className="muted">{bill.customerAddress}</small></td>
                <td>{formatPeriod(bill.period)}</td>
                <td>{bill.usage} m³</td>
                <td>{formatMoney(bill.baseAmount)}</td>
                <td>{bill.lateFee > 0 ? formatMoney(bill.lateFee) : '-'}</td>
                <td><strong>{formatMoney(bill.amountDue)}</strong></td>
                <td><Badge status={bill.receiptPrinted ? 'Sudah Dicetak' : 'Belum Dicetak'} /></td>
                <td>
                  <button className="primary small" disabled={!bill.receiptPrinted || enabledMethods.length === 0} onClick={() => setSelected(bill)} title={bill.receiptPrinted ? 'Registrar pago' : 'Imprima primero el recibo'} type="button">
                    Registrar pago
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
      </TableCard>

      <section className="stat-grid four">
        <StatCard stat={{ label: `Recaudado — ${formatPeriodLabel(period)}`, tone: 'green', value: formatMoney(totalMonth) }} />
        {methods.filter((method) => method.enabled || (summary[method.code] ?? 0) > 0).map((method) => (
          <StatCard key={method.code} stat={{ label: method.label, tone: 'blue', value: formatMoney(summary[method.code] ?? 0) }} />
        ))}
      </section>

      <section className="panel filter-bar">
        <label>
          Mes de los pagos registrados
          <input max={currentPeriod()} onChange={(event) => setPeriod(event.target.value || currentPeriod())} type="month" value={period} />
        </label>
      </section>

      <TableCard footer={`${payments.length} pagos registrados`} title="Pagos registrados">
          <thead>
            <tr><th>Fecha</th><th>Suscriptor</th><th>Periodo</th><th>Medio</th><th>Comprobante</th><th>Valor</th><th>Registró</th><th>Estado</th><th>Acciones</th></tr>
          </thead>
          <tbody>
            {payments.length === 0 && <tr><td colSpan={9}>No hay pagos registrados en {formatPeriodLabel(period)}.</td></tr>}
            {payments.map((payment) => (
              <tr key={payment.id}>
                <td>{formatDateTime(payment.paidAt)}</td>
                <td>{payment.customerCode} — {payment.customerName}</td>
                <td>{formatPeriod(payment.period)}</td>
                <td>{payment.methodLabel}</td>
                <td>{payment.reference ?? '-'}</td>
                <td><strong>{formatMoney(payment.amount)}</strong></td>
                <td>{payment.registeredBy ?? '-'}</td>
                <td><Badge status={payment.status === 'voided' ? 'Dibatalkan' : 'Lunas'} /></td>
                <td className="action-cell-center">
                  {payment.hasProof && <button className="ghost small" onClick={() => void openPaymentProof(payment.id).catch((error: unknown) => notify(error instanceof Error ? error.message : 'No se pudo abrir el soporte.'))} type="button">Soporte</button>}
                  {payment.status !== 'voided' && <button className="danger-btn small" onClick={() => void voidPayment(payment)} type="button">Anular</button>}
                </td>
              </tr>
            ))}
          </tbody>
      </TableCard>

      {selected && (
        <RegisterPaymentModal
          bill={selected}
          methods={enabledMethods}
          onClose={() => setSelected(null)}
          onSaved={(payment) => {
            notify(`Pago de ${payment.customerName} por ${formatMoney(payment.amount)} registrado.`)
            setSelected(null)
            setBills((current) => current.filter((bill) => bill.billId !== payment.billId))
            setReloadKey((key) => key + 1)
          }}
        />
      )}
    </>
  )
}

function RegisterPaymentModal({
  bill,
  methods,
  onClose,
  onSaved,
}: {
  bill: PayableBill
  methods: PaymentMethodOption[]
  onClose: () => void
  onSaved: (payment: OfficePayment) => void
}) {
  const [method, setMethod] = useState<PaymentMethodCode>(methods[0]?.code ?? 'nequi')
  const [reference, setReference] = useState('')
  const [paidAt, setPaidAt] = useState(todayIso())
  const [note, setNote] = useState('')
  const [proof, setProof] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const selectedMethod = methods.find((item) => item.code === method)
  const needsReference = Boolean(selectedMethod?.requiresReference)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    if (needsReference && !reference.trim()) {
      setError('Escriba el número de comprobante de la transferencia.')
      return
    }
    if (proof && (!PROOF_TYPES.includes(proof.type) || proof.size > PROOF_MAX_BYTES)) {
      setError('El soporte debe ser JPG, PNG o PDF de máximo 2 MB.')
      return
    }
    setIsSaving(true)
    try {
      onSaved(await registerOfficePayment({ billId: bill.billId, method, note, paidAt, proof, reference }))
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'No se pudo registrar el pago.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form aria-label="Registrar pago" className="modal payment-modal" onSubmit={(event) => void submit(event)}>
        <div className="modal-head">
          <div>
            <h2>Registrar pago</h2>
            <p>{bill.customerCode} — {bill.customerName} · {formatPeriod(bill.period)}</p>
          </div>
        </div>
        <div className="modal-grid one-column">
        <div className="total-box">
          <span>Total a pagar hoy (factura {formatMoney(bill.baseAmount)}{bill.lateFee > 0 ? ` + recargo ${formatMoney(bill.lateFee)}` : ''})</span>
          <strong>{formatMoney(bill.amountDue)}</strong>
        </div>
        <small className="muted">El recargo por mora se recalcula con la fecha en que se recibió el dinero.</small>
        <label>
          Medio de pago
          <div className="payment-methods">
            {methods.map((item) => (
              <button className={method === item.code ? 'method-card active' : 'method-card'} key={item.code} onClick={() => setMethod(item.code)} type="button">
                <Icon name={item.code === 'tunai' ? 'money' : 'wallet'} />
                {item.label}
              </button>
            ))}
          </div>
        </label>
        <label>
          {needsReference ? 'Número de comprobante (obligatorio)' : 'Número de comprobante (opcional)'}
          <input maxLength={60} onChange={(event) => setReference(event.target.value)} placeholder={method === 'nequi' ? 'Ej.: M1234567' : 'Número de la transacción'} required={needsReference} value={reference} />
        </label>
        <label>
          Fecha en que se recibió
          <input max={todayIso()} onChange={(event) => setPaidAt(event.target.value)} required type="date" value={paidAt} />
        </label>
        <label>
          Soporte (opcional: captura o PDF, máx. 2 MB)
          <input accept="image/jpeg,image/png,application/pdf" onChange={(event) => setProof(event.target.files?.[0] ?? null)} type="file" />
        </label>
        <label>
          Nota (opcional)
          <textarea maxLength={500} onChange={(event) => setNote(event.target.value)} rows={2} value={note} />
        </label>
        {error && <p className="error-panel">{error}</p>}
        </div>
        <div className="modal-foot">
          <button className="ghost" onClick={onClose} type="button">Cancelar</button>
          <button className="primary" disabled={isSaving} type="submit">{isSaving ? 'Guardando...' : 'Registrar pago'}</button>
        </div>
      </form>
    </div>
  )
}
