/** Payment methods accepted at the office (see be/app/Support/PaymentMethods.php). */

export type PaymentMethodCode = 'nequi' | 'daviplata' | 'transferencia' | 'tunai'

export type PaymentMethodOption = {
  code: PaymentMethodCode
  enabled: boolean
  label: string
  requiresReference: boolean
}

export type PaymentMethodPayload = { code: PaymentMethodCode; enabled: boolean; label: string; requires_reference: boolean }

export function mapPaymentMethods(methods: PaymentMethodPayload[] | undefined): PaymentMethodOption[] {
  return (methods ?? []).map((method) => ({
    code: method.code,
    enabled: method.enabled,
    label: method.label,
    requiresReference: method.requires_reference,
  }))
}
