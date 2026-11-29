import { formatLongDate, formatMoney, formatMonthYear } from '../../../utils/locale'
import type { FieldCustomer } from './petugasData'

/** Lo que el celular necesita del tablero para armar el recibo (FieldDashboardSummary). */
export type ReceiptSettings = {
  adminFee: number
  dueDay: number
  /** Recargo por mora: se suma pasado el día límite (Bill::lateFeeAmount en el servidor). */
  lateFee?: number
  organizationName?: string
  organizationPhone?: string
  paymentMethods?: string[]
  period: string
  waterRate: number
}

export type ReceiptData = {
  amount: number
  /** true = la lectura sigue en el celular y el valor se calculó aquí (misma fórmula del servidor). */
  amountIsEstimate: boolean
  currentMeter: number
  customerCode: string
  customerName: string
  dueDate: Date | null
  /** Parte del valor que es recargo por mora (0 si no hay). */
  lateFee: number
  organizationName: string
  organizationPhone?: string
  paymentMethods: string[]
  period: string
  previousMeter: number
  usage: number
}

/**
 * Recibo del periodo activo, o null si el suscriptor aún no tiene lectura de ese mes.
 * El valor del servidor manda; sin señal se calcula con consumo × tarifa + cargo fijo
 * (lo mismo que MeterReadingService en el servidor).
 */
export function buildReceipt(customer: FieldCustomer, settings: ReceiptSettings | null | undefined, now = new Date()): ReceiptData | null {
  const period = settings?.period || customer.billingPeriod
  if (!period || !/^\d{4}-\d{2}$/.test(period)) return null
  const reading = customer.meterHistory?.find((item) => item.period === period)
  if (!reading) return null

  const usage = Math.max(reading.currentMeter - reading.previousMeter, 0)
  const isCurrentBill = customer.billingPeriod === period && customer.billAmount > 0
  const serverAmount = isCurrentBill ? customer.billAmount : reading.billAmount
  const amountIsEstimate = !(serverAmount > 0)
  if (amountIsEstimate && !settings) return null

  const [year, month] = period.split('-').map(Number)
  const lastDay = new Date(year, month, 0).getDate()
  const dueDate = settings?.dueDay ? new Date(year, month - 1, Math.min(Math.max(settings.dueDay, 1), lastDay)) : null
  // Igual que el servidor: el recargo corre desde el día siguiente al límite.
  const pastDue = dueDate ? now > new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate(), 23, 59, 59, 999) : false
  const lateFee = amountIsEstimate
    ? (pastDue ? Math.max(settings?.lateFee ?? 0, 0) : 0)
    : (isCurrentBill ? customer.lateFeeAmount ?? 0 : reading.lateFeeAmount ?? 0)
  const estimate = settings ? usage * settings.waterRate + settings.adminFee + lateFee : 0

  return {
    amount: amountIsEstimate ? estimate : serverAmount,
    amountIsEstimate,
    currentMeter: reading.currentMeter,
    customerCode: customer.id,
    customerName: customer.name,
    dueDate,
    lateFee,
    organizationName: settings?.organizationName?.trim() || 'el acueducto',
    organizationPhone: settings?.organizationPhone?.trim() || undefined,
    paymentMethods: settings?.paymentMethods ?? [],
    period,
    previousMeter: reading.previousMeter,
    usage,
  }
}

function joinSpanish(items: string[]) {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} o ${items.at(-1)}`
}

/**
 * Texto del recibo. `bold` usa *negrilla* de WhatsApp; el correo va sin marcas.
 * Corto a propósito: se lee completo en la vista previa de WhatsApp.
 */
export function receiptText(data: ReceiptData, bold = true): string {
  const b = (text: string) => (bold ? `*${text}*` : text)
  const [year, month] = data.period.split('-').map(Number)
  const lines = [
    b(`Recibo de agua · ${data.organizationName}`),
    '',
    `Suscriptor: ${data.customerName} (${data.customerCode})`,
    `Periodo: ${formatMonthYear(year, month)}`,
    `Lectura anterior: ${data.previousMeter} m³`,
    `Lectura actual: ${data.currentMeter} m³`,
    `Consumo: ${data.usage} m³`,
    b(`Valor a pagar: ${formatMoney(data.amount)}`),
  ]
  if (data.lateFee > 0) lines.push(`Incluye recargo por mora: ${formatMoney(data.lateFee)}`)
  if (data.dueDate) lines.push(`Fecha límite: ${formatLongDate(data.dueDate)}`)
  lines.push('')
  lines.push(data.paymentMethods.length > 0
    ? `Puede pagar por ${joinSpanish(data.paymentMethods)}, o en la oficina del acueducto.`
    : 'Puede pagar en la oficina del acueducto.')
  if (data.organizationPhone) lines.push(`Dudas: ${data.organizationPhone}`)
  if (data.amountIsEstimate) lines.push('Valor calculado en campo; la oficina lo confirma.')
  return lines.join('\n')
}

export function receiptSubject(data: ReceiptData): string {
  const [year, month] = data.period.split('-').map(Number)
  return `Recibo de agua ${formatMonthYear(year, month)} · ${data.customerName}`
}

/** wa.me abre WhatsApp con el chat del suscriptor y el texto escrito (el lector solo toca Enviar). */
export function whatsappUrl(phone: string, text: string): string {
  return `https://wa.me/57${phone}?text=${encodeURIComponent(text)}`
}

export function mailtoUrl(email: string, subject: string, text: string): string {
  // El correo ya viene validado del servidor; algunos clientes no entienden «%40» en la dirección.
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`
}
