import { useEffect, useState } from 'react'
import { Badge } from '../../../components/Badge'
import { Icon } from '../../../components/Icon'
import { StatCard } from '../../../components/StatCard'
import { financeRepository, type Deposit, type DepositPayment } from '../../../app/services/financeRepository'
import type { SetPage } from '../../../types'
import { formatDateTime, formatMoney, statusLabel } from '../../../utils/locale'

export function DepositDetailPage({ notify, setPage }: { notify: (message: string) => void; setPage: SetPage }) {
  const depositId = readSelectedDepositId()
  const [deposit, setDeposit] = useState<Deposit>()
  const [physicalTotal, setPhysicalTotal] = useState(0)
  const [note, setNote] = useState('')

  useEffect(() => {
    if (!depositId) return
    void financeRepository.getDepositById(depositId)
      .then((nextDeposit) => {
        setDeposit(nextDeposit)
        setPhysicalTotal(nextDeposit?.physical_total ?? nextDeposit?.digital_total ?? 0)
      })
      .catch((error) => notify(error instanceof Error ? error.message : 'No se pudo cargar la entrega.'))
  }, [depositId, notify])

  if (!deposit) {
    return (
      <div className="full-detail">
        <button className="back-link" onClick={() => setPage('verification')}><Icon name="back" />Volver a verificar entregas</button>
        <article className="panel">
          <p>No se encontró la entrega. Selecciónela en la página Verificar entregas.</p>
        </article>
      </div>
    )
  }

  const discrepancy = physicalTotal - deposit.digital_total
  const canVerify = deposit.status === 'pending'

  async function refetch() {
    if (!depositId) return
    setDeposit(await financeRepository.getDepositById(depositId))
  }

  async function handleVerify() {
    try {
      const result = await financeRepository.verifyDeposit(deposit!.id, { decision: 'verified', note: note || undefined, physical_total: physicalTotal })
      setDeposit(result.deposit)
      notify(result.deposit.status === 'pending'
        ? 'Los pagos correctos quedaron verificados. La entrega sigue pendiente porque hay pagos rechazados.'
        : 'Entrega verificada. La caja se actualizó.')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudo verificar la entrega.')
    }
  }

  async function handleReject() {
    try {
      await financeRepository.verifyDeposit(deposit!.id, { decision: 'rejected', note: note || undefined, physical_total: physicalTotal })
      notify('Entrega rechazada.')
      await refetch()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudo rechazar la entrega.')
    }
  }

  async function updatePayment(payment: DepositPayment, status: DepositPayment['status']) {
    try {
      const updatedDeposit = await financeRepository.updateDepositPaymentStatus(deposit!.id, payment.id, status)
      setDeposit(updatedDeposit)
      notify(`Pago de ${payment.customer_name} cambiado a ${statusLabel(paymentStatusLabel(status))}.`)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudo actualizar el estado del pago.')
    }
  }

  return (
    <div className="full-detail">
      <button className="back-link" onClick={() => setPage('verification')}><Icon name="back" />Verificar entregas / Detalle</button>
      <article className="panel deposit-head compact-deposit-head">
        <h1>Entrega de {deposit.officer.name} <Badge status={depositStatusLabel(deposit.status)} /></h1>
        <div className="meta-grid">
          <span>Número de entrega <b>{deposit.deposit_number}</b></span>
          <span>Lector <b>{deposit.officer.name}</b></span>
          <span>Periodo <b>{deposit.period}</b></span>
          <span>Fecha de entrega <b>{formatDateTime(deposit.submitted_at)}</b></span>
          <span>Suscriptores cobrados <b>{deposit.payment_summary.count}</b></span>
        </div>
      </article>
      <section className="stat-grid three compact-summary-cards">
        <StatCard stat={{ label: 'Efectivo', value: formatMoney(deposit.payment_summary.cash) }} />
        <StatCard stat={{ label: 'QRIS', value: formatMoney(deposit.payment_summary.qris) }} />
        <StatCard stat={{ label: 'Total registrado', tone: 'blue', value: formatMoney(deposit.digital_total) }} />
      </section>
      <section className="panel deposit-discrepancy-panel">
        <div className="panel-title">
          <h3>Verificación del dinero</h3>
        </div>
        <div className="meta-grid">
          <label className="grid gap-1">
            Dinero recibido
            <input
              disabled={deposit.status !== 'pending'}
              onChange={(event) => setPhysicalTotal(Number(event.target.value) || 0)}
              type="number"
              value={physicalTotal}
            />
          </label>
          <span>Valor registrado <b>{formatMoney(deposit.digital_total)}</b></span>
          <span>Diferencia <b>{formatMoney(deposit.status === 'pending' ? discrepancy : (deposit.discrepancy ?? 0))}</b></span>
          <span>Estado de la diferencia <b>{(deposit.status === 'pending' ? discrepancy : (deposit.discrepancy ?? 0)) === 0 ? 'Sin diferencia' : 'Revisar'}</b></span>
        </div>
        {deposit.status === 'pending' && (
          <label className="grid gap-1">
            Nota (opcional)
            <input onChange={(event) => setNote(event.target.value)} value={note} />
          </label>
        )}
      </section>
      <section className="panel deposit-payment-panel">
        <div className="panel-title">
          <div>
            <h3>Pagos incluidos en la entrega</h3>
            <p>Cada fila es el pago de un suscriptor dentro de esta entrega.</p>
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Pago</th>
                <th>Código</th>
                <th>Nombre</th>
                <th>Zona</th>
                <th>Consumo</th>
                <th>Total</th>
                <th>Medio</th>
                <th>Recibo firmado</th>
                <th>Comprobante QRIS</th>
                <th>Estado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {(deposit.payments ?? []).map((payment) => (
                <tr key={payment.id}>
                  <td>{payment.id}</td>
                  <td>{payment.customer_id}</td>
                  <td>{payment.customer_name}</td>
                  <td>{payment.customer_area ?? '-'}</td>
                  <td>{payment.total_usage} m3</td>
                  <td><strong>{formatMoney(payment.bill_amount)}</strong></td>
                  <td>{statusLabel(payment.method)}</td>
                  <td>
                    {payment.proof_preview ? (
                      <a className="table-link" href={payment.proof_preview} rel="noreferrer" target="_blank">Ver foto</a>
                    ) : payment.proof_name ? (
                      <span>{payment.proof_name}</span>
                    ) : (
                      <span className="muted">Sin archivo</span>
                    )}
                  </td>
                  <td>
                    {payment.method !== 'QRIS' ? (
                      <span className="muted">No aplica</span>
                    ) : payment.qris_proof_preview ? (
                      <a className="table-link" href={payment.qris_proof_preview} rel="noreferrer" target="_blank">Ver QRIS</a>
                    ) : payment.qris_proof_name ? (
                      <span>{payment.qris_proof_name}</span>
                    ) : (
                      <span className="muted">Sin archivo</span>
                    )}
                  </td>
                  <td><Badge status={paymentStatusLabel(payment.status)} /></td>
                  <td className="action-cell-center deposit-payment-actions">
                    <button className="ghost small" disabled={deposit.status !== 'pending'} onClick={() => updatePayment(payment, 'pending')} type="button">Pendiente</button>
                    <button className="primary small" disabled={deposit.status !== 'pending'} onClick={() => updatePayment(payment, 'verified')} type="button">Verificar</button>
                    <button className="danger-btn small" disabled={deposit.status !== 'pending'} onClick={() => updatePayment(payment, 'rejected')} type="button">Rechazar</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <div className="bottom-action">
        <span>Total efectivo: {formatMoney(deposit.payment_summary.cash)} | Total transferencias: {formatMoney(deposit.payment_summary.qris)} | <b>Total: {formatMoney(deposit.digital_total)}</b></span>
        {deposit.status === 'pending' && (
          <>
            <button className="danger-btn" onClick={handleReject}>Rechazar entrega</button>
            <button className="primary" disabled={!canVerify} onClick={handleVerify}>Verificar entrega</button>
          </>
        )}
      </div>
    </div>
  )
}

function paymentStatusLabel(status: DepositPayment['status']) {
  if (status === 'verified') return 'Terverifikasi'
  if (status === 'rejected') return 'Ditolak'
  return 'Pending'
}

function depositStatusLabel(status: Deposit['status']) {
  if (status === 'verified') return 'Terverifikasi'
  if (status === 'rejected') return 'Ditolak'
  return 'Menunggu'
}

function readSelectedDepositId(): number | undefined {
  const raw = sessionStorage.getItem('pamsimas-selected-deposit-id')
  const parsed = raw ? Number(raw) : NaN
  return Number.isFinite(parsed) ? parsed : undefined
}


