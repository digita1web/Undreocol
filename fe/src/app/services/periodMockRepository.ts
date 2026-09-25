import { listDeposits } from './financeMockRepository'

/**
 * Daftar periode yang pernah ada di data simulasi lokal.
 * Digabungkan: periode setoran + periode tagihan dari pelanggan mock.
 */
export const periodMockRepository = {
  async listPeriods(): Promise<string[]> {
    const periods = new Set<string>(listDeposits().map((deposit) => deposit.period))

    // Periode tagihan yang tercatat di detail pelanggan (mock shared customers).
    const customers = readMockCustomers()
    customers.forEach((customer) => {
      if (customer.billingPeriod) periods.add(customer.billingPeriod)
      customer.meterHistory?.forEach((reading) => {
        if (reading.period) periods.add(reading.period)
      })
    })

    return Array.from(periods).sort().reverse()
  },
}

type MockFieldCustomer = {
  billingPeriod?: string
  meterHistory?: Array<{ period?: string }>
}

function readMockCustomers(): MockFieldCustomer[] {
  try {
    const raw = window.localStorage.getItem('pamsimas.mock.field.customers.v1')
    return raw ? (JSON.parse(raw) as MockFieldCustomer[]) : []
  } catch {
    return []
  }
}