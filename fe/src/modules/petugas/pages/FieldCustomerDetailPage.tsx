import { useState } from 'react'
import { Badge } from '../../../components/Badge'
import { Icon } from '../../../components/Icon'
import { TableCard } from '../../../components/TableCard'
import { ConsentModal } from '../components/ConsentModal'
import { ReceiptSharePanel } from '../components/ReceiptSharePanel'
import type { ReceiptSettings } from '../data/receiptMessage'
import type { SetPage } from '../../../types'
import type { FieldCustomer } from '../data/petugasData'
import { getFieldPaymentStatus } from '../data/petugasData'
import { formatDate, formatMoney, formatMonthYear, statusLabel } from '../../../utils/locale'
import { formatSerial } from '../../../app/ocr/meterSerial'

type FieldCustomerDetailPageProps = {
  customer: FieldCustomer
  notify: (message: string) => void
  onCustomerUpdated: (customer: FieldCustomer) => void
  /** Tarifa, día de pago, acueducto y medios de pago (del tablero) para el recibo. */
  receiptSettings?: ReceiptSettings | null
  setPage: SetPage
}

export function FieldCustomerDetailPage({ customer, notify, onCustomerUpdated, receiptSettings, setPage }: FieldCustomerDetailPageProps) {
  const organizationName = receiptSettings?.organizationName
  const [consentOpen, setConsentOpen] = useState(false)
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
            <dt>Serie del medidor</dt>
            <dd data-testid="detalle-serie">{customer.meterSerial ? formatSerial(customer.meterSerial) : 'Sin registrar (use Escanear)'}</dd>
            {customer.lote && (<><dt>Lote</dt><dd>{customer.lote}</dd></>)}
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
            // Payments are received at the office (Nequi, Daviplata, transfer).
            <p className="muted">El suscriptor paga en la oficina del acueducto.</p>
          )}
        </section>
      </div>

      <section className="panel contact-card">
        <div className="panel-title">
          <h3><Icon name="user" />Contacto del suscriptor</h3>
        </div>
        {customer.contactConsentAt ? (
          <dl>
            {customer.contactPhone && (<><dt>Celular</dt><dd>{customer.contactPhone}</dd></>)}
            {customer.contactEmail && (<><dt>Correo</dt><dd>{customer.contactEmail}</dd></>)}
            <dt>Autorizó</dt>
            <dd>{formatDate(customer.contactConsentAt)}</dd>
          </dl>
        ) : (
          <p className="muted">Sin autorización. Para enviarle el recibo por WhatsApp o correo, el suscriptor debe autorizar el uso de sus datos.</p>
        )}
        <button className="ghost block" onClick={() => setConsentOpen(true)} type="button">
          {customer.contactConsentAt ? 'Cambiar celular o correo' : 'Pedir autorización y guardar contacto'}
        </button>
        <ReceiptSharePanel customer={customer} notify={notify} onCustomerUpdated={onCustomerUpdated} settings={receiptSettings} />
      </section>
      {consentOpen && (
        <ConsentModal
          customer={customer}
          onClose={() => setConsentOpen(false)}
          onSaved={(saved, notice) => { onCustomerUpdated(saved); setConsentOpen(false); notify(notice) }}
          organizationName={organizationName}
        />
      )}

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
