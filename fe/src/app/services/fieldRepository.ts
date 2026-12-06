import { appEnvironment } from '../config/environment'
import { fieldCustomersSeed, fieldProfileSeed, getFieldBillingSettings, type FieldCustomer, type FieldMeterHistory, type FieldProfile } from '../../modules/petugas/data/petugasData'
import type { Customer } from '../../types'
import { readMockCustomers, writeMockCustomers } from './mockApiService'
import { mockOfficerRepository } from './adminMockRepository'
import { apiRequest, NetworkError } from './apiClient'
import { cacheGet, cachePut } from '../offline/offlineDb'
import { applyAssignmentsToCustomers, applyConsentsToCustomers, applyQueueToCustomers, applySharesToCustomers, currentOwner, enqueueReading, listAssignments, listConsents, listQueue, listShares, syncNow } from '../offline/syncEngine'

export type FieldRepository = {
  getDashboard(): Promise<FieldDashboardSummary>
  getProfile(): Promise<FieldProfile>
  listCustomers(): Promise<FieldCustomer[]>
  saveMeter(customerId: string, previousMeter: number, currentMeter: number, billAmount: number, submittedAt: string, billingPeriod: string, extras?: MeterReadingExtras): Promise<FieldCustomer>
}

/** Photo evidence and OCR suggestion attached to a reading. */
export type MeterReadingExtras = { ocrConfidence?: number | null; ocrValue?: number | null; photo?: Blob | null }

export type FieldDashboardSummary = {
  assignedCustomers: number
  monthlyBillTotal: number
  paidCustomers: number
  pendingDepositAmount: number
  pendingVerificationAmount: number
  period: string
  recordedMeters: number
  waterRate: number
  adminFee: number
  lateFee: number
  dueDay: number
  /** Black (integer m³) drums of the meter model, for the photo OCR. */
  meterDrums: number
  /** Nombre del acueducto (responsable de los datos en la autorización). */
  organizationName?: string
  /** Teléfono o WhatsApp del acueducto, para el recibo. */
  organizationPhone?: string
  /** Medios de pago activos («Nequi», «Daviplata»…), para el recibo. */
  paymentMethods?: string[]
}


const CUSTOMER_KEY = 'pamsimas.mock.field.customers.v1'

function read<T>(key: string, seed: T): T {
  const stored = window.localStorage.getItem(key)
  if (!stored) {
    window.localStorage.setItem(key, JSON.stringify(seed))
    return structuredClone(seed)
  }
  try { return JSON.parse(stored) as T } catch { window.localStorage.setItem(key, JSON.stringify(seed)); return structuredClone(seed) }
}

function write<T>(key: string, value: T) { window.localStorage.setItem(key, JSON.stringify(value)) }

function parseArea(area: string) {
  const [location = '', kampung = '-'] = area.split(' - ')
  const parts = location.split('/').map((part) => part.trim())
  return {
    kampung,
    rt: parts[2] || 'Manzana 1',
    rw: parts[1] || 'Zona 6',
  }
}

function toFieldCustomer(customer: Customer, legacy?: FieldCustomer): FieldCustomer {
  const area = parseArea(customer.area)
  const meterStart = customer.meterStart ?? legacy?.lastMeter ?? 0
  const meterEnd = customer.meterEnd ?? legacy?.currentMeter ?? meterStart
  const hasMeter = customer.meterEnd !== undefined || legacy?.meterStatus === 'Sudah Dicatat'
  const paymentMethod = customer.paymentMethod === 'Tunai' || customer.paymentMethod === 'QRIS' ? customer.paymentMethod : legacy?.paymentMethod
  const billingPeriod = customer.meterPeriod ?? legacy?.billingPeriod
  const meterHistory = legacy?.meterHistory ?? (billingPeriod && hasMeter ? [{
    billAmount: customer.billAmount ?? legacy?.billAmount ?? (Math.max(meterEnd - meterStart, 0) * 3000 + 5000),
    currentMeter: meterEnd,
    period: billingPeriod,
    previousMeter: meterStart,
    submittedAt: legacy?.meterSubmittedAt ?? customer.meterRecordedAt ?? '',
    usage: Math.max(meterEnd - meterStart, 0),
  }] : [])

  return {
    address: customer.address,
    backendId: legacy?.backendId,
    billId: legacy?.billId,
    billAmount: customer.billAmount ?? legacy?.billAmount ?? (hasMeter ? Math.max(meterEnd - meterStart, 0) * 3000 + 5000 : 0),
    billingPeriod,
    billStatus: customer.paymentStatus === 'Lunas'
      ? 'Lunas'
      : legacy?.billStatus === 'Sudah Membayar' || (paymentMethod && legacy?.depositStatus !== 'Terverifikasi')
        ? 'Sudah Membayar'
        : legacy?.billStatus === 'Lunas'
          ? 'Lunas'
          : 'Menunggak',
    currentMeter: meterEnd,
    depositStatus: legacy?.depositStatus,
    dusun: customer.area.startsWith('Sector 1') ? 'Sector 1' : 'Sector 3',
    id: customer.id,
    kampung: area.kampung,
    lastMeter: meterStart,
    meterStatus: hasMeter ? 'Sudah Dicatat' : 'Belum Dicatat',
    meterSubmittedAt: legacy?.meterSubmittedAt,
    receiptPrintedAt: legacy?.receiptPrintedAt,
    meterHistory,
    name: customer.name,
    paymentMethod,
    paymentPaidAt: legacy?.paymentPaidAt,
    paymentProofName: legacy?.paymentProofName,
    paymentProofPreview: legacy?.paymentProofPreview,
    qrisProofName: legacy?.qrisProofName,
    qrisProofPreview: legacy?.qrisProofPreview,
    rt: area.rt,
    rw: area.rw,
    zone: customer.area,
  }
}

function readSharedFieldCustomers() {
  const officer = mockOfficerRepository.list().find((item) => item.username.toLowerCase().includes('budi') || item.name === 'Budi Santoso')
  const assignedAreas = new Set(officer?.areas ?? [])
  const masterCustomers = readMockCustomers().filter((customer) => assignedAreas.has(customer.area))
  const legacyCustomers = read<FieldCustomer[]>(CUSTOMER_KEY, fieldCustomersSeed)
  const seededCustomerIds = new Set(fieldCustomersSeed.map((customer) => customer.id))
  return masterCustomers.map((customer) => {
    // A newly created master customer starts with no history. Legacy field
    // state is only allowed for the original demo customers.
    const legacy = seededCustomerIds.has(customer.id)
      ? legacyCustomers.find((item) => item.id === customer.id)
      : undefined
    return toFieldCustomer(customer, legacy)
  })
}

function writeSharedFieldCustomers(customers: FieldCustomer[]) {
  write(CUSTOMER_KEY, customers)
}


export const mockFieldRepository: FieldRepository = {
  async getDashboard() {
    const customers = readSharedFieldCustomers()
    const billingSettings = getFieldBillingSettings()
    return {
      assignedCustomers: customers.length,
      monthlyBillTotal: customers.reduce((total, customer) => total + customer.billAmount, 0),
      paidCustomers: customers.filter((customer) => customer.billStatus === 'Lunas').length,
      pendingDepositAmount: customers.filter((customer) => customer.depositStatus === 'Belum Disetorkan').reduce((total, customer) => total + customer.billAmount, 0),
      pendingVerificationAmount: customers.filter((customer) => customer.depositStatus === 'Menunggu Verifikasi').reduce((total, customer) => total + customer.billAmount, 0),
      period: customers.find((customer) => customer.billingPeriod)?.billingPeriod ?? '',
      recordedMeters: customers.filter((customer) => customer.meterStatus === 'Sudah Dicatat').length,
      waterRate: billingSettings.waterRate,
      adminFee: billingSettings.adminFee,
      lateFee: billingSettings.lateFee,
      dueDay: billingSettings.dueDay,
      meterDrums: 5,
    }
  },
  async getProfile() {
    const officer = mockOfficerRepository.list().find((item) => item.username.toLowerCase().includes('budi') || item.name === 'Budi Santoso')
    if (!officer) return structuredClone(fieldProfileSeed)

    return {
      ...fieldProfileSeed,
      area: officer.areas?.join(', ') || 'Sin zona asignada',
      avatar: officer.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase(),
      name: officer.name,
      phone: officer.phone,
      photo: officer.photoUrl,
      status: officer.status,
      username: officer.username,
    }
  },
  async listCustomers() {
    const customers = readSharedFieldCustomers()
    writeSharedFieldCustomers(customers)
    return customers
  },
  async saveMeter(customerId, previousMeter, currentMeter, billAmount, submittedAt, billingPeriod) {
    const customers = readSharedFieldCustomers()
    const customer = customers.find((item) => item.id === customerId)
    if (!customer) throw new Error('No se encontró el suscriptor.')
    const history: FieldMeterHistory[] = [
      ...(customer.meterHistory ?? []).filter((reading) => reading.period !== billingPeriod),
      { billAmount, currentMeter, period: billingPeriod, previousMeter, submittedAt, usage: currentMeter - previousMeter },
    ].sort((left, right) => left.period.localeCompare(right.period))
    const next = { ...customer, baseBillAmount: billAmount, billAmount, billStatus: 'Menunggak' as const, currentMeter, lastMeter: previousMeter, lateFeeAmount: undefined, meterHistory: history, meterStatus: 'Sudah Dicatat' as const, meterSubmittedAt: submittedAt, receiptPrintedAt: undefined, billingPeriod }
    write(CUSTOMER_KEY, customers.map((item) => item.id === customerId ? next : item))
    const masterCustomers = readMockCustomers()
    writeMockCustomers(masterCustomers.map((item) => item.id === customerId ? { ...item, billAmount, meterEnd: currentMeter, meterPeriod: billingPeriod, meterRecordedAt: submittedAt, meterStart: previousMeter, meterUsage: currentMeter - previousMeter, paymentStatus: 'Belum Membayar' as const, status: 'Menunggak' as const } : item))
    return next
  },
}

const realCustomerCache = new Map<string, FieldCustomer>()

/**
 * Network first; on NO SIGNAL (NetworkError) fall back to the last route
 * downloaded on this phone. Other errors (expired session...) propagate.
 */
async function withRouteCache<T>(name: string, load: () => Promise<T>): Promise<T> {
  const owner = currentOwner()
  try {
    const value = await load()
    if (owner) await cachePut(`route:${owner}:${name}`, value).catch(() => undefined)
    return value
  } catch (error) {
    if (!(error instanceof NetworkError) || !owner) throw error
    const cached = await cacheGet<T>(`route:${owner}:${name}`).catch(() => undefined)
    if (cached) return cached.value
    throw new Error('Sin conexión y sin datos guardados en este celular. Conéctese una vez para descargar su ruta.')
  }
}

/** When the route was last downloaded on this phone (null if never). */
export async function routeSavedAt(): Promise<string | null> {
  const owner = currentOwner()
  if (!owner) return null
  return (await cacheGet(`route:${owner}:customers`).catch(() => undefined))?.savedAt ?? null
}


export const realFieldRepository: FieldRepository = {
  async getDashboard() {
    return await withRouteCache('dashboard', async () => {
    const response = await apiRequest<{ data: { assigned_customers: number; monthly_bill_total: number; paid_customers: number; pending_deposit_amount: number; pending_verification_amount: number; period: string; recorded_meters: number; water_rate_per_m3: number; admin_fee: number; late_fee: number; due_day: number; meter_drums?: number; organization_name?: string | null; organization_phone?: string | null; payment_methods?: string[] } }>('/petugas/dashboard')
    const waterRate = Number(response.data.water_rate_per_m3)
    const adminFee = Number(response.data.admin_fee)
    const lateFee = Number(response.data.late_fee)
    const dueDay = Number(response.data.due_day)

    return {
      assignedCustomers: response.data.assigned_customers,
      monthlyBillTotal: Number(response.data.monthly_bill_total),
      paidCustomers: response.data.paid_customers,
      pendingDepositAmount: Number(response.data.pending_deposit_amount),
      pendingVerificationAmount: Number(response.data.pending_verification_amount),
      period: response.data.period,
      recordedMeters: response.data.recorded_meters,
      waterRate,
      adminFee,
      lateFee,
      dueDay,
      meterDrums: Number(response.data.meter_drums ?? 5) || 5,
      organizationName: response.data.organization_name ?? undefined,
      organizationPhone: response.data.organization_phone ?? undefined,
      paymentMethods: response.data.payment_methods ?? [],
    }
    })
  },
  async getProfile() {
    return await withRouteCache('profile', async () => {
    const response = await apiRequest<{ data: { area: string; avatar?: string | null; gender?: string | null; name: string; phone?: string | null; photo_url?: string | null; role: string; status: 'aktif' | 'nonaktif'; username: string; regions?: Array<{ id: number; kampung: string | null; rt: string; rw: string | null; rw_id?: number | null }> } }>('/petugas/account')
    return {
      area: response.data.area,
      avatar: response.data.avatar ?? response.data.name.slice(0, 2).toUpperCase(),
      gender: response.data.gender === 'perempuan' ? 'Perempuan' : response.data.gender === 'laki-laki' ? 'Laki-laki' : '',
      name: response.data.name,
      phone: response.data.phone ?? '-',
      photo: response.data.photo_url ?? undefined,
      role: response.data.role,
      status: response.data.status === 'aktif' ? 'Aktif' as const : 'Nonaktif' as const,
      username: response.data.username,
      regions: response.data.regions ?? [],
    }
    })
  },
  async listCustomers() {
    const downloaded = await withRouteCache('customers', async () => {
    const first = await apiRequest<{ data: FieldCustomer[]; meta: { current_page: number; last_page: number } }>('/petugas/customers?per_page=100&page=1')
    const pages = await Promise.all(Array.from({ length: Math.max(first.meta.last_page - 1, 0) }, (_, index) =>
      apiRequest<{ data: FieldCustomer[] }>(`/petugas/customers?per_page=100&page=${index + 2}`),
    ))
    return [...first.data, ...pages.flatMap((page) => page.data)]
    })
    // Readings still on the phone show as recorded on top of the route.
    const customers = applyAssignmentsToCustomers(applySharesToCustomers(
      applyConsentsToCustomers(applyQueueToCustomers(downloaded, await listQueue().catch(() => [])), await listConsents().catch(() => [])),
      await listShares().catch(() => []),
    ), await listAssignments().catch(() => []))
    customers.forEach((customer) => realCustomerCache.set(customer.id, customer))
    return customers
  },
  /**
   * Offline-first: the reading is stored on the phone first, then sent if
   * there is signal. Without signal it stays queued and is synchronised later.
   */
  async saveMeter(customerId, previousMeter, currentMeter, _billAmount, _submittedAt, billingPeriod, extras) {
    let customer = realCustomerCache.get(customerId)
    if (!customer) customer = (await this.listCustomers()).find((item) => item.id === customerId)
    if (!customer?.backendId) throw new Error('No se encontró el suscriptor en la ruta descargada.')

    const queued = await enqueueReading({ currentMeter, customer, ocrConfidence: extras?.ocrConfidence, ocrValue: extras?.ocrValue, period: billingPeriod, photo: extras?.photo, previousMeter })
    const summary = await syncNow()
    const synced = summary.customers.find((item) => item.backendId === customer.backendId)
    if (synced) {
      realCustomerCache.set(customerId, synced)
      return synced
    }

    const stillQueued = (await listQueue()).find((item) => item.clientUuid === queued.clientUuid)
    if (stillQueued?.status === 'rejected') throw new Error(stillQueued.message ?? 'La lectura fue rechazada; revísela en Sincronización.')
    const local = applyQueueToCustomers([customer], stillQueued ? [stillQueued] : [])[0]
    realCustomerCache.set(customerId, local)
    return local
  },
}


export const fieldRepository: FieldRepository = appEnvironment.useMockApi ? mockFieldRepository : realFieldRepository
