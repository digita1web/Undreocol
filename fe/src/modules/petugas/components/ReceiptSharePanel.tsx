import { useState } from 'react'
import { enqueueShare, syncNow } from '../../../app/offline/syncEngine'
import type { ShareChannel } from '../../../app/offline/offlineDb'
import { formatDateTime } from '../../../utils/locale'
import type { FieldCustomer } from '../data/petugasData'
import { buildReceipt, mailtoUrl, receiptSubject, receiptText, whatsappUrl, type ReceiptSettings } from '../data/receiptMessage'

type Props = {
  customer: FieldCustomer
  notify: (message: string) => void
  onCustomerUpdated: (customer: FieldCustomer) => void
  settings: ReceiptSettings | null | undefined
}

const CHANNEL_LABEL: Record<ShareChannel, string> = { email: 'correo', whatsapp: 'WhatsApp' }

/**
 * «Enviar recibo»: abre WhatsApp (wa.me) o el correo del celular con el recibo
 * escrito; el lector solo toca Enviar. Se guarda una constancia en el celular que
 * la oficina recibe al sincronizar. Solo con autorización de datos vigente.
 */
export function ReceiptSharePanel({ customer, notify, onCustomerUpdated, settings }: Props) {
  const [confirming, setConfirming] = useState<ShareChannel | null>(null)
  const receipt = buildReceipt(customer, settings)

  if (!customer.contactConsentAt || (!customer.contactPhone && !customer.contactEmail)) return null
  if (!receipt) {
    return <p className="muted receipt-share-note">Para enviar el recibo, primero registre la lectura de este mes.</p>
  }
  if (customer.billingPeriod === receipt.period && customer.billStatus === 'Lunas') {
    return <p className="muted receipt-share-note">La factura de este mes ya está pagada.</p>
  }

  const last = customer.lastReceiptShare
  const sentThisPeriod = last?.period === receipt.period ? last : null

  function send(channel: ShareChannel) {
    if (!receipt) return
    if (sentThisPeriod && confirming !== channel) {
      setConfirming(channel)
      return
    }
    setConfirming(null)
    const url = channel === 'whatsapp'
      ? whatsappUrl(customer.contactPhone!, receiptText(receipt, true))
      : mailtoUrl(customer.contactEmail!, receiptSubject(receipt), receiptText(receipt, false))
    // Primero se abre (en el mismo toque, o el celular lo bloquea); la constancia va después.
    window.open(url, channel === 'whatsapp' ? '_blank' : '_self', 'noopener')

    const sharedAt = new Date().toISOString()
    onCustomerUpdated({ ...customer, lastReceiptShare: { channel, period: receipt.period, sharedAt } })
    void enqueueShare({ amount: receipt.amount, channel, customer, period: receipt.period })
      .then(() => syncNow())
      .catch((error: unknown) => notify(error instanceof Error ? error.message : 'No se pudo guardar la constancia del envío.'))
  }

  return (
    <div className="receipt-share">
      <details className="receipt-preview">
        <summary>Ver el recibo que se enviará</summary>
        <pre>{receiptText(receipt, false)}</pre>
      </details>
      {sentThisPeriod && (
        <p className="receipt-sent" role="status">
          Ya se envió por {CHANNEL_LABEL[sentThisPeriod.channel]}: {formatDateTime(sentThisPeriod.sharedAt)}
        </p>
      )}
      {confirming && (
        <p className="field-error" role="alert">
          Este recibo ya se envió. Toque otra vez «{confirming === 'whatsapp' ? 'Enviar por WhatsApp' : 'Enviar por correo'}» para mandarlo de nuevo.
        </p>
      )}
      <div className="receipt-share-actions">
        {customer.contactPhone && (
          <button className="primary" onClick={() => send('whatsapp')} type="button">Enviar por WhatsApp</button>
        )}
        {customer.contactEmail && (
          <button className="ghost" onClick={() => send('email')} type="button">Enviar por correo</button>
        )}
      </div>
    </div>
  )
}
