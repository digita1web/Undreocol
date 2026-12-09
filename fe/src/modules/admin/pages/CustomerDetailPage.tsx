import { useEffect, useState } from 'react'
import { Badge } from '../../../components/Badge'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import { TableCard } from '../../../components/TableCard'
import { getAdminCustomerDetail, revokeCustomerConsent, type AdminCustomerDetail } from '../services/adminApi'
import type { Customer, SetPage } from '../../../types'
import { formatLongDate, formatMoney, formatMonthYear } from '../../../utils/locale'
import { formatSerial } from '../../../app/ocr/meterSerial'

export function CustomerDetailPage({ setPage }: { setPage: SetPage }) {
  const selectedCustomer = readSelectedCustomer()
  const [detail, setDetail] = useState<AdminCustomerDetail | null>(null)
  const [error, setError] = useState('')
  const [pageNumber, setPageNumber] = useState(1)
  const [confirmarRetiro, setConfirmarRetiro] = useState(false)
  const [retirando, setRetirando] = useState(false)
  const [avisoRetiro, setAvisoRetiro] = useState('')
  const [recarga, setRecarga] = useState(0)
  const pageSize = 15

  async function retirarAutorizacion() {
    setRetirando(true)
    setAvisoRetiro('')
    try {
      await revokeCustomerConsent(selectedCustomer.id)
      setConfirmarRetiro(false)
      setAvisoRetiro('Autorización retirada. Se borraron el celular y el correo; ya no se le enviarán recibos.')
      setRecarga((n) => n + 1)
    } catch (fallo) {
      setAvisoRetiro(fallo instanceof Error ? fallo.message : 'No se pudo retirar la autorización.')
    } finally {
      setRetirando(false)
    }
  }

  useEffect(() => {
    if (!selectedCustomer.id) {
      setError('Primero seleccione un suscriptor en la lista de suscriptores.')
      return
    }
    const controller = new AbortController()
    void getAdminCustomerDetail(selectedCustomer.id, controller.signal)
      .then(setDetail)
      .catch((fetchError) => {
        if (fetchError instanceof DOMException && fetchError.name === 'AbortError') return
        setError(fetchError instanceof Error ? fetchError.message : 'No se pudo cargar el detalle del suscriptor.')
      })
    return () => controller.abort()
  }, [selectedCustomer.id, recarga])

  const customer = detail?.customer ?? selectedCustomer
  const area = parseCustomerArea(customer.area)
  const initials = customer.name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()
  const currentBill = detail?.currentBill
  const isPaid = currentBill?.status === 'lunas'
  const history = detail?.history ?? []
  const averageUsage = history.length > 0 ? Math.round(history.reduce((total, bill) => total + bill.usage, 0) / history.length) : 0
  const paginatedHistory = history.slice((pageNumber - 1) * pageSize, pageNumber * pageSize)

  return (
    <>
      <PageHeader
        action={<button className="ghost" onClick={() => setPage('customers')}><Icon name="back" />Volver</button>}
        subtitle="Información del suscriptor, estado de facturación e historial."
        title="Detalle del suscriptor"
      />
      {error && <section className="error-panel"><strong>No se pudo cargar el detalle</strong><p>{error}</p></section>}
      <section className="field-customer-detail admin-customer-detail">
        <article className="profile-card customer-identity-card compact-identity-card">
          <div className="photo-avatar text-avatar">{initials}</div>
          <h2>{customer.name}</h2>
          <Badge status={customer.status} />
          <div className="plain-detail-list">
            <span><small>Código</small><b>{customer.id}</b></span>
            <span><small>Dirección</small><b>{customer.address}</b></span>
            <span><small>Zona</small><b>{area.dusun} / {area.rw} / {area.rt}</b></span>
            <span><small>Barrio</small><b>{area.kampung}</b></span>
            <span><small>Desde</small><b>{formatDate(detail?.customer.joinedAt)}</b></span>
            <span><small>Serie del medidor</small><b>{detail?.customer.meterSerial ? formatSerial(detail.customer.meterSerial) : 'Sin registrar'}</b></span>
            {detail?.customer.meterManufacturedOn && <span><small>Medidor fabricado</small><b>{formatDate(detail.customer.meterManufacturedOn)}</b></span>}
            <span><small>Lote</small><b>{detail?.customer.lote || '-'}</b></span>
            <span><small>Cédula</small><b>{detail?.customer.documentNumber ? Number(detail.customer.documentNumber).toLocaleString('es-CO') : 'Sin registrar'}</b></span>
            <span><small>Celular WhatsApp</small><b>{detail?.customer.contactPhone || 'Sin autorizar'}</b></span>
            {detail?.customer.contactEmail && <span><small>Correo</small><b>{detail.customer.contactEmail}</b></span>}
            {detail?.customer.contactConsentAt && <span><small>Autorizó sus datos</small><b>{formatDate(detail.customer.contactConsentAt.slice(0, 10))}</b></span>}
          </div>
          {(detail?.customer.contactPhone || detail?.customer.contactEmail) && !confirmarRetiro && (
            <button className="ghost small danger" data-testid="retirar-autorizacion" onClick={() => setConfirmarRetiro(true)} type="button">Retirar autorización de datos</button>
          )}
          {confirmarRetiro && (
            <div className="update-confirm" role="alertdialog" aria-label="Confirmar retiro de la autorización">
              <p><strong>¿El suscriptor pidió que ya no le escriban?</strong> Se borran su celular y su correo, y no se le podrán enviar recibos por WhatsApp ni correo hasta que autorice de nuevo. La constancia de la autorización se conserva (Ley 1581).</p>
              <div className="update-actions">
                <button className="primary small" disabled={retirando} onClick={() => void retirarAutorizacion()} type="button">{retirando ? 'Retirando...' : 'Sí, retirar la autorización'}</button>
                <button className="ghost small" disabled={retirando} onClick={() => setConfirmarRetiro(false)} type="button">Cancelar</button>
              </div>
            </div>
          )}
          {avisoRetiro && <p className="setting-card-note" role="status">{avisoRetiro}</p>}
        </article>

        <article className="panel current-bill-card">
          <div className="panel-title">
            <h3><Icon name="receipt" />Última factura</h3>
            <Badge status={!currentBill ? 'Belum Ada Tagihan' : isPaid ? 'Lunas' : 'Menunggak'} />
          </div>
          <div className="bill-summary-grid compact-bill-grid">
            <span><small>Periodo</small><b>{formatPeriod(currentBill?.period)}</b></span>
            <span><small>Consumo</small><b>{currentBill?.usage ?? 0} m3</b></span>
            <span><small>Total facturado</small><b className={!isPaid && currentBill ? 'money-red' : ''}>{formatCurrency(currentBill?.amount ?? 0)}</b></span>
            <span><small>Consumo promedio</small><b>{averageUsage} m³/mes</b></span>
            <span><small>Impresión del recibo</small><b>{currentBill?.printStatus === 'sudah_dicetak' ? 'Impreso' : 'Sin imprimir'}</b></span>
            <span><small>Recargo por mora</small><b>{formatCurrency(currentBill?.lateFee ?? 0)}</b></span>
          </div>
          {currentBill?.depositId && (
            <div className="button-group align-right">
              <button className="primary small" onClick={() => {
                sessionStorage.setItem('pamsimas-selected-deposit-id', String(currentBill.depositId))
                setPage('deposit-detail')
              }} type="button"><Icon name="wallet" />Ver entrega</button>
            </div>
          )}
        </article>
      </section>

      <TableCard
        footer={`Mostrando ${history.length === 0 ? 0 : (pageNumber - 1) * pageSize + 1}-${Math.min(pageNumber * pageSize, history.length)} de ${history.length} registros`}
        pagination={{ onPageChange: setPageNumber, page: pageNumber, pageSize, total: history.length }}
        title="Historial de consumo y facturación"
      >
        <thead><tr><th>Periodo</th><th>Lectura anterior</th><th>Lectura actual</th><th>Consumo</th><th>Factura</th><th>Estado</th></tr></thead>
        <tbody>
          {paginatedHistory.length === 0 && <tr><td colSpan={6}>Todavía no hay lecturas ni facturas.</td></tr>}
          {paginatedHistory.map((bill) => (
            <tr key={bill.invoiceNumber}>
              <td><strong>{formatPeriod(bill.period)}</strong></td>
              <td>{bill.meterPrevious}</td>
              <td>{bill.meterCurrent}</td>
              <td>{bill.usage} m3</td>
              <td><strong>{formatCurrency(bill.amount)}</strong></td>
              <td><Badge status={bill.status === 'lunas' ? 'Lunas' : 'Menunggak'} /></td>
            </tr>
          ))}
        </tbody>
      </TableCard>
    </>
  )
}

function readSelectedCustomer(): Customer {
  try {
    const rawCustomer = sessionStorage.getItem('pamsimas-selected-customer')
    if (rawCustomer) return JSON.parse(rawCustomer) as Customer
  } catch {
    // Direct URL access uses a safe placeholder until a customer is selected.
  }
  return { address: '-', area: '-', id: '', name: 'Ningún suscriptor seleccionado', status: 'Nonaktif' }
}

function parseCustomerArea(area: string) {
  const [location = '', kampung = '-'] = area.split(' - ')
  const parts = location.split('/').map((part) => part.trim())
  return {
    dusun: parts[0] || '-',
    kampung,
    rt: parts[2] || '-',
    rw: parts[1] || '-',
  }
}

function formatCurrency(value: number) {
  return formatMoney(value)
}

function formatDate(value?: string) {
  if (!value) return '-'
  return formatLongDate(value)
}

function formatPeriod(value?: string) {
  if (!value) return '-'
  const [year, month] = value.split('-').map(Number)
  return formatMonthYear(year, month)
}
