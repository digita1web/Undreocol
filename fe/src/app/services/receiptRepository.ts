import { appEnvironment } from '../config/environment'
import * as mock from './receiptMockRepository'
import { receiptRealRepository } from './receiptRealRepository'

export type { Receipt } from './receiptMockRepository'

export const receiptRepository = appEnvironment.useMockApi ? {
  async listOfficerNames() { return mock.listOfficerNames() },
  async listReceipts(period: string, officerName?: string) { return mock.listReceipts(period, officerName) },
  async markPrinted(receipts: mock.Receipt[], period: string) { return mock.markPrinted(receipts.map((receipt) => receipt.customer_id), period) },
  async updateReceiptMeter(customerId: string, period: string, previousMeter: number, currentMeter: number) { return mock.updateReceiptMeter(customerId, period, previousMeter, currentMeter) },
} : receiptRealRepository
