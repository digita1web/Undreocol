import { appEnvironment } from '../../../app/config/environment'
import { createIdempotencyKey } from '../../../app/services/apiClient'
import { apiRequest, fetchAdminBlobUrl } from './adminApi'
import { mapPaymentMethods, type PaymentMethodCode, type PaymentMethodOption, type PaymentMethodPayload } from './paymentMethods'

export type { PaymentMethodCode, PaymentMethodOption } from './paymentMethods'

/**
 * Payments received at the aqueduct office (Nequi, Daviplata, bank
 * transfer and, if enabled in Ajustes, cash). Backend:
 * be/app/Http/Controllers/Api/Admin/OfficePaymentController.php
 */

export type PayableBill = {
  amountDue: number
  baseAmount: number
  billId: number
  customerAddress: string
  customerCode: string
  customerName: string
  invoiceNumber: string
  lateFee: number
  period: string
  receiptPrinted: boolean
  usage: number
}

export type OfficePayment = {
  amount: number
  billId: number
  customerCode: string
  customerName: string
  hasProof: boolean
  id: number
  method: string
  methodLabel: string
  note: string | null
  paidAt: string | null
  period: string | null
  reference: string | null
  registeredBy: string | null
  status: 'verified' | 'voided' | string
}

export type RegisterPaymentInput = {
  billId: number
  method: PaymentMethodCode
  note?: string
  paidAt: string
  proof?: File | null
  reference?: string
}

type PaymentPayload = {
  amount: number
  bill_id: number
  customer_code: string | null
  customer_name: string | null
  has_proof: boolean
  id: number
  method: string
  method_label: string
  note: string | null
  paid_at: string | null
  period: string | null
  reference: string | null
  registered_by: string | null
  status: string
}

const MOCK_ERROR = 'El registro de pagos necesita el servidor; no está disponible en modo de prueba.'

function mapPayment(payment: PaymentPayload): OfficePayment {
  return {
    amount: payment.amount,
    billId: payment.bill_id,
    customerCode: payment.customer_code ?? '-',
    customerName: payment.customer_name ?? '-',
    hasProof: payment.has_proof,
    id: payment.id,
    method: payment.method,
    methodLabel: payment.method_label,
    note: payment.note,
    paidAt: payment.paid_at,
    period: payment.period,
    reference: payment.reference,
    registeredBy: payment.registered_by,
    status: payment.status,
  }
}

export async function searchPayableBills(search: string, signal?: AbortSignal): Promise<{ bills: PayableBill[]; methods: PaymentMethodOption[] }> {
  if (appEnvironment.useMockApi) throw new Error(MOCK_ERROR)

  const response = await apiRequest<{
    data: Array<{
      amount_due: number; base_amount: number; bill_id: number; customer_address: string | null; customer_code: string | null
      customer_name: string | null; invoice_number: string; late_fee: number; period: string; receipt_printed: boolean; usage: number
    }>
    methods: PaymentMethodPayload[]
  }>(`/admin/payments/payable?search=${encodeURIComponent(search.trim())}`, { signal })

  return {
    bills: response.data.map((bill) => ({
      amountDue: bill.amount_due,
      baseAmount: bill.base_amount,
      billId: bill.bill_id,
      customerAddress: bill.customer_address ?? '',
      customerCode: bill.customer_code ?? '-',
      customerName: bill.customer_name ?? '-',
      invoiceNumber: bill.invoice_number,
      lateFee: bill.late_fee,
      period: bill.period,
      receiptPrinted: bill.receipt_printed,
      usage: bill.usage,
    })),
    methods: mapPaymentMethods(response.methods),
  }
}

export async function listOfficePayments(period: string, signal?: AbortSignal): Promise<{ payments: OfficePayment[]; summary: Record<string, number> }> {
  if (appEnvironment.useMockApi) throw new Error(MOCK_ERROR)

  const response = await apiRequest<{ data: PaymentPayload[]; summary: Record<string, number> }>(`/admin/payments?period=${encodeURIComponent(period)}`, { signal })

  return { payments: response.data.map(mapPayment), summary: response.summary ?? {} }
}

export async function registerOfficePayment(input: RegisterPaymentInput): Promise<OfficePayment> {
  if (appEnvironment.useMockApi) throw new Error(MOCK_ERROR)

  const form = new FormData()
  form.append('bill_id', String(input.billId))
  form.append('method', input.method)
  form.append('paid_at', input.paidAt)
  if (input.reference?.trim()) form.append('reference', input.reference.trim())
  if (input.note?.trim()) form.append('note', input.note.trim())
  if (input.proof) form.append('proof', input.proof)

  const response = await apiRequest<{ data: PaymentPayload }>('/admin/payments', {
    body: form,
    // One key per submission: a double click or a retry cannot register twice.
    headers: { 'Idempotency-Key': createIdempotencyKey('office-payment') },
    method: 'POST',
  }, false)

  return mapPayment(response.data)
}

export async function voidOfficePayment(paymentId: number, reason: string): Promise<OfficePayment> {
  if (appEnvironment.useMockApi) throw new Error(MOCK_ERROR)

  const response = await apiRequest<{ data: PaymentPayload }>(`/admin/payments/${paymentId}/void`, {
    body: JSON.stringify({ reason }),
    headers: { 'Idempotency-Key': createIdempotencyKey('void-payment') },
    method: 'POST',
  })

  return mapPayment(response.data)
}

export async function openPaymentProof(paymentId: number) {
  const url = await fetchAdminBlobUrl(`/admin/payments/${paymentId}/proof`)
  window.open(url, '_blank', 'noopener')
  // Give the new tab time to load the blob before releasing it.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
