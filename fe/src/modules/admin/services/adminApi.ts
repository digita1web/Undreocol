import type { Customer, DashboardSummary, Officer } from '../../../types'
import { apiService } from '../../../app/services/apiService'
import { appEnvironment } from '../../../app/config/environment'
import { mockPublicRepository } from '../../../app/services/publicRepository'
import { mockOfficerRepository } from '../../../app/services/adminMockRepository'
import { getCashBalance, listDeposits, listExpenses } from '../../../app/services/financeMockRepository'
import { getSession, logout, markPasswordChangeRequired } from '../../../app/services/authService'
import type { CustomerPageInput, CustomerPageResult } from '../../../app/services/customerRepository'
import {
  defaultPublicServiceCards,
  publicFaq,
  type PublicMapSettings,
  type PublicMember,
  type PublicProfileContent,
  type PublicServiceCard,
} from '../../publik/data/publicData'
import { areaUnits } from '../data/regionData'
import { MONTH_NAMES_ES } from '../../../utils/locale'
import { mapPaymentMethods, type PaymentMethodOption, type PaymentMethodPayload } from './paymentMethods'

const TOKEN_KEY = 'pamsimas.admin.token'
const MONTH_NAMES = MONTH_NAMES_ES

type LaravelDashboardResponse = {
  data?: unknown
}

type LaravelPaginator<T> = {
  data: T[]
}

export type ApiRegion = {
  capacity_households?: number
  dusun: 'Sector 1' | 'Sector 3' | string
  dusun_id?: number
  dusunId?: number
  households: number
  id: number
  is_assigned: boolean
  kampung: string
  name: string
  rt: string
  rw: string
}

type LaravelOfficer = {
  id: number
  officer_code: string
  name: string
  username: string
  phone: string
  gender?: string | null
  photo_url?: string | null
  status: 'aktif' | 'nonaktif'
  customers_count: number
  regions: ApiRegion[]
}

type LaravelPublicMap = {
  contact_label?: string | null
  contact_whatsapp?: string | null
  coverage?: string | null
  description?: string | null
  guide_description?: string | null
  guide_steps?: string[] | null
  guide_title?: string | null
  map_image_url?: string | null
  map_note?: string | null
  status?: string | null
  title?: string | null
}

type LaravelProfileMember = {
  description?: string | null
  id?: number
  name?: string | null
  photo_url?: string | null
  position?: string | null
}

type LaravelProfile = {
  address?: string | null
  contact_whatsapp?: string | null
  description?: string | null
  established?: string | null
  footer_contact_label?: string | null
  members?: LaravelProfileMember[] | null
  name?: string | null
  office_hours_days?: string | null
  office_hours_time?: string | null
  service_cards?: Array<{ desc?: string | null; icon?: string | null; title?: string | null }> | null
  title?: string | null
}

export type PublicFaqItem = {
  answer: string
  category?: string
  id: string
  question: string
}

export type PublicSummary = {
  activeCustomers: number
  overduePercentage: number
  servedAreas: string[]
}

/** Editable printed-receipt layout. Mirrors be/app/Support/ReceiptLayout.php. */
export type ReceiptLayout = {
  /** Color de la factura (#RRGGBB, contraste >= 4,5 sobre blanco). */
  accentColor: string
  city: string
  currencySymbol: string
  fixedFeeLabel: string
  notes: string[]
  orgLine1: string
  orgLine2: string
  orgEmail: string
  orgName: string
  orgPhone: string
  orgWeb: string
  /** Facturas por hoja carta: 1 (grande), 2 (normal) o 4 (compactas). */
  perPage: 1 | 2 | 4
  stampLabel: string
  title: string
}

export const RECEIPT_LAYOUT_MAX_NOTES = 5
export const RECEIPT_PER_PAGE_OPTIONS = [1, 2, 4] as const
export const RECEIPT_DEFAULT_COLOR = '#007A55'
export const RECEIPT_MIN_CONTRAST = 4.5

/** Contraste de un color #RRGGBB contra el blanco (igual que ReceiptLayout::contrastOnWhite). */
export function contrastOnWhite(hex: string): number {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!m) return 1
  const canal = (par: string) => { const c = parseInt(par, 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
  const luz = 0.2126 * canal(m[1]) + 0.7152 * canal(m[2]) + 0.0722 * canal(m[3])
  return Math.round((1.05 / (luz + 0.05)) * 100) / 100
}

/** Color que se usa al imprimir: el elegido, o el de UndreoCol si no se lee bien. */
export function receiptAccent(layout: ReceiptLayout): string {
  return contrastOnWhite(layout.accentColor) >= RECEIPT_MIN_CONTRAST ? layout.accentColor.toUpperCase() : RECEIPT_DEFAULT_COLOR
}

export const DEFAULT_RECEIPT_LAYOUT: ReceiptLayout = {
  accentColor: RECEIPT_DEFAULT_COLOR,
  city: 'Municipio',
  currencySymbol: '$',
  fixedFeeLabel: 'Mantenimiento alcantarillado',
  notes: [
    'Presentar un reclamo no suspende la obligación de pagar esta factura.',
    'Después del día {dia_vencimiento} de cada mes se cobra un recargo por mora de {recargo}.',
    'Con dos (2) meses de atraso el servicio se suspende hasta ponerse al día.',
  ],
  orgLine1: 'Asociación de usuarios del acueducto',
  orgLine2: 'NIT: 000.000.000-0',
  orgEmail: '',
  orgName: 'ACUEDUCTO COMUNITARIO',
  orgPhone: '',
  orgWeb: '',
  perPage: 2,
  stampLabel: 'Sello',
  title: 'Factura de servicio de acueducto',
}

type ReceiptLayoutPayload = {
  accent_color?: string | null
  city?: string | null
  currency_symbol?: string | null
  fixed_fee_label?: string
  notes?: string[] | null
  org_line1?: string | null
  org_line2?: string | null
  org_email?: string | null
  org_name?: string
  org_phone?: string | null
  org_web?: string | null
  per_page?: number | null
  stamp_label?: string | null
  title?: string
}

function mapReceiptLayout(payload: ReceiptLayoutPayload | undefined): ReceiptLayout {
  const d = DEFAULT_RECEIPT_LAYOUT
  return {
    accentColor: payload?.accent_color || d.accentColor,
    city: payload?.city ?? d.city,
    currencySymbol: payload?.currency_symbol ?? d.currencySymbol,
    fixedFeeLabel: payload?.fixed_fee_label ?? d.fixedFeeLabel,
    notes: Array.isArray(payload?.notes) ? payload.notes : d.notes,
    orgLine1: payload?.org_line1 ?? d.orgLine1,
    orgLine2: payload?.org_line2 ?? d.orgLine2,
    orgEmail: payload?.org_email ?? d.orgEmail,
    orgName: payload?.org_name ?? d.orgName,
    orgPhone: payload?.org_phone ?? d.orgPhone,
    orgWeb: payload?.org_web ?? d.orgWeb,
    perPage: ([1, 2, 4] as const).find((n) => n === Number(payload?.per_page)) ?? d.perPage,
    stampLabel: payload?.stamp_label ?? d.stampLabel,
    title: payload?.title ?? d.title,
  }
}

function toReceiptLayoutPayload(layout: ReceiptLayout): ReceiptLayoutPayload {
  return {
    accent_color: layout.accentColor,
    city: layout.city,
    currency_symbol: layout.currencySymbol,
    fixed_fee_label: layout.fixedFeeLabel,
    notes: layout.notes.map((note) => note.trim()).filter(Boolean).slice(0, RECEIPT_LAYOUT_MAX_NOTES),
    org_line1: layout.orgLine1,
    org_line2: layout.orgLine2,
    org_email: layout.orgEmail.trim() || null,
    org_name: layout.orgName,
    org_phone: layout.orgPhone.trim() || null,
    org_web: layout.orgWeb.trim() || null,
    per_page: layout.perPage,
    stamp_label: layout.stampLabel,
    title: layout.title,
  }
}

/** Same rules as ReceiptLayout::money()/renderNote() on the backend. */
export function formatReceiptMoney(value: number, layout: ReceiptLayout) {
  return `${layout.currencySymbol} ${Math.round(value).toLocaleString('es-CO')}`.trim()
}

export function renderReceiptNote(note: string, dueDay: number, lateFee: number, layout: ReceiptLayout) {
  return note.replaceAll('{dia_vencimiento}', String(dueDay)).replaceAll('{recargo}', formatReceiptMoney(lateFee, layout))
}

export type SystemSettings = {
  activeMonth: string
  activeYear: string
  adminFee: string
  dueDate: string
  lateFee: string
  /** Integer (black) drums of the meter model, used by the photo OCR (3-8). */
  meterDrums: string
  /** Payment methods accepted at the office, with their enabled flag. */
  paymentMethods: PaymentMethodOption[]
  receiptLayout: ReceiptLayout
  /** data: URI of the receipt logo ('' = use the bundled generic logo). */
  receiptLogoUrl: string
  receiptLogoIsCustom: boolean
  signatoryName: string
  signatoryTitle: string
  waterRate: string
}

export type AdminAccount = {
  avatar: string
  email: string
  gender: string
  name: string
  photo: string
  username: string
}

export type CustomerBillDetail = {
  amount: number
  baseAmount: number
  depositId?: number | null
  invoiceNumber: string
  lateFee: number
  meterCurrent: number
  meterPrevious: number
  paidAt?: string | null
  paymentMethod?: string | null
  period: string
  printStatus: string
  status: string
  usage: number
}

export type AdminCustomerDetail = {
  currentBill?: CustomerBillDetail | null
  customer: Customer & { joinedAt?: string }
  history: CustomerBillDetail[]
}

export type OfficerDepositDetail = {
  cash: number
  customerCount: number
  date?: string | null
  id: number
  period: string
  qris: number
  status: 'pending' | 'verified' | 'rejected'
  total: number
}

export type OfficerReading = {
  currentMeter: number
  customerCode: string
  customerName: string
  hasPhoto: boolean
  id: number
  ocrValue: number | null
  period: string
  previousMeter: number
  recordedAt: string | null
  usage: number
}

export type AdminOfficerDetail = {
  officer: Officer
  /** Latest meter readings registered by this reader. */
  readings: OfficerReading[]
  summary: {
    customers: number
    pendingReadings: number
    recordedReadings: number
    totalBill: number
  }
}

type DashboardSummaryPayload = {
  activity_logs?: Array<{
    action?: string
    actor_name?: string
    description?: string
    id?: number | string
    logged_at?: string
  }>
  active_customers?: number
  activeCustomers?: number
  pending_deposits?: number
  pendingDeposits?: number
  monthly_expenses?: number
  monthlyExpenses?: number
  payment?: {
    paid_percentage?: number
    paidPercentage?: number
    unpaid_percentage?: number
    unpaidPercentage?: number
  }
  cash_accounts?: {
    cash?: number
    qris?: number
  }
  cashAccounts?: {
    cash?: number
    qris?: number
  }
  accounts?: Array<{ balance?: number; name?: string; type?: string }>
  collected_this_month?: number
  unpaid_bills?: number
  period_label?: string
  periodLabel?: string
  billing_window?: {
    due_day?: number
    is_overdue?: boolean
    late_fee?: number
    period_end?: string
    period_start?: string
  }
}

export async function getDashboardSummary(signal?: AbortSignal): Promise<DashboardSummary> {
  if (appEnvironment.useMockApi) {
    const customers = await apiService.customers.list(signal)
    const activeCustomers = customers.filter((customer) => customer.status !== 'Nonaktif')
    const paidCustomers = activeCustomers.filter((customer) => customer.status === 'Aktif').length
    const paidPercentage = activeCustomers.length > 0 ? Math.round((paidCustomers / activeCustomers.length) * 100) : 0
    const settings = await getSystemSettings()
    const month = MONTH_NAMES.indexOf(settings.activeMonth) + 1 || new Date().getMonth() + 1
    const year = Number(settings.activeYear) || new Date().getFullYear()
    const dueDay = Math.min(Math.max(Number(settings.dueDate) || 25, 1), new Date(year, month, 0).getDate())
    const periodStart = `${year}-${String(month).padStart(2, '0')}-01`
    const periodEnd = `${year}-${String(month).padStart(2, '0')}-${String(dueDay).padStart(2, '0')}`

    return {
      activities: [{ action: 'mock', actorName: 'Modo de prueba', description: 'Los datos se guardan en este navegador (localStorage).', id: 'mock-dashboard-activity', loggedAt: new Date().toISOString() }],
      activeCustomers: activeCustomers.length,
      pendingDeposits: listDeposits().filter((deposit) => deposit.status === 'pending').length,
      monthlyExpenses: listExpenses().filter((expense) => expense.status === 'posted').reduce((total, expense) => total + expense.amount, 0),
      payment: { paidPercentage, unpaidPercentage: activeCustomers.length > 0 ? 100 - paidPercentage : 0 },
      cashAccounts: { cash: getCashBalance(1), qris: getCashBalance(2) },
      accounts: [{ balance: getCashBalance(1), name: 'Caja efectivo', type: 'tunai' }],
      collectedThisMonth: 0,
      unpaidBills: 0,
      periodLabel: 'Modo de prueba',
      billingWindow: {
        dueDay,
        isOverdue: new Date() > new Date(`${periodEnd}T23:59:59`),
        lateFee: Number(settings.lateFee) || 0,
        periodEnd,
        periodStart,
      },
    }
  }
  const payload = await apiRequest<LaravelDashboardResponse | DashboardSummaryPayload>('/admin/dashboard', { signal })
  const summary = ('data' in payload ? payload.data : payload) as DashboardSummaryPayload

  return normalizeDashboardSummary(summary)
}

export async function getAdminCustomers(signal?: AbortSignal): Promise<Customer[]> {
  return apiService.customers.list(signal)
}

export async function getAdminCustomerPage(input: CustomerPageInput, signal?: AbortSignal): Promise<CustomerPageResult> {
  return apiService.customers.listPage(input, signal)
}

export async function createAdminCustomer(customer: Customer): Promise<Customer> {
  return apiService.customers.create(customer)
}

export async function updateAdminCustomer(customer: Customer): Promise<Customer> {
  return apiService.customers.update(customer)
}

export async function deleteAdminCustomer(customerId: string): Promise<void> {
  await apiService.customers.remove(customerId)
}

/**
 * Ley 1581: el suscriptor retira su autorización. Se borran su celular y su correo; la constancia
 * (firma, fecha y quién la retiró) se conserva y queda en el registro de actividad.
 */
export async function revokeCustomerConsent(customerCode: string): Promise<void> {
  await apiRequest(`/admin/customers/${encodeURIComponent(customerCode)}/consent`, { method: 'DELETE' })
}

export async function getAdminCustomerDetail(customerCode: string, signal?: AbortSignal): Promise<AdminCustomerDetail> {
  if (appEnvironment.useMockApi) {
    const customer = (await apiService.customers.list(signal)).find((item) => item.id === customerCode)
    if (!customer) throw new Error('No se encontró el suscriptor.')
    const usage = customer.meterUsage ?? Math.max((customer.meterEnd ?? 0) - (customer.meterStart ?? 0), 0)
    const currentBill = customer.meterEnd === undefined ? null : {
      amount: customer.billAmount ?? usage * 3000 + 5000,
      baseAmount: customer.billAmount ?? usage * 3000 + 5000,
      invoiceNumber: `INV-${customer.id}`,
      lateFee: 0,
      meterCurrent: customer.meterEnd,
      meterPrevious: customer.meterStart ?? 0,
      period: customer.meterPeriod ?? '',
      printStatus: 'belum_dicetak',
      status: customer.paymentStatus === 'Lunas' ? 'lunas' : 'belum_lunas',
      usage,
    }
    return { currentBill, customer, history: currentBill ? [currentBill] : [] }
  }

  type LaravelBillDetail = {
    amount: number
    base_amount: number
    deposit_id?: number | null
    invoice_number: string
    late_fee: number
    meter_current: number
    meter_previous: number
    paid_at?: string | null
    payment_method?: string | null
    period: string
    print_status: string
    status: string
    usage: number
  }
  type LaravelCustomerDetail = {
    current_bill?: LaravelBillDetail | null
    customer: {
      address: string
      customer_code: string
      dusun?: string | null
      joined_at?: string | null
      kampung?: string | null
      name: string
      rt?: string | null
      rw?: string | null
      status: 'aktif' | 'menunggak' | 'nonaktif'
      document_number?: string | null
      lote?: string | null
      meter_serial?: string | null
      meter_manufactured_on?: string | null
      contact_phone?: string | null
      contact_email?: string | null
      contact_consent_at?: string | null
    }
    history: LaravelBillDetail[]
  }
  const response = await apiRequest<{ data: LaravelCustomerDetail }>(`/admin/customers/${encodeURIComponent(customerCode)}`, { signal })
  const payload = response.data
  const customer: Customer & { joinedAt?: string } = {
    address: payload.customer.address,
    area: `${payload.customer.dusun ?? '-'} / ${payload.customer.rw ?? '-'} / ${payload.customer.rt ?? '-'} - ${payload.customer.kampung ?? '-'}`,
    id: payload.customer.customer_code,
    joinedAt: payload.customer.joined_at ?? undefined,
    name: payload.customer.name,
    contactPhone: payload.customer.contact_phone ?? null,
    contactEmail: payload.customer.contact_email ?? null,
    contactConsentAt: payload.customer.contact_consent_at ?? null,
    documentNumber: payload.customer.document_number ?? null,
    lote: payload.customer.lote ?? null,
    meterManufacturedOn: payload.customer.meter_manufactured_on ?? null,
    meterSerial: payload.customer.meter_serial ?? null,
    status: payload.customer.status === 'aktif' ? 'Aktif' : payload.customer.status === 'menunggak' ? 'Menunggak' : 'Nonaktif',
  }

  return {
    currentBill: payload.current_bill ? mapCustomerBillDetail(payload.current_bill) : null,
    customer,
    history: payload.history.map(mapCustomerBillDetail),
  }
}

export async function getAdminRegions(signal?: AbortSignal): Promise<ApiRegion[]> {
  if (appEnvironment.useMockApi) {
    return [
      ...areaUnits.map((region, index) => ({
        dusun: region.dusun,
        households: region.households,
        id: index + 1,
        is_assigned: false,
        kampung: region.kampung,
        name: `${region.rt} - ${region.kampung}`,
        rt: region.rt,
        rw: region.rw,
      })),
      ...readMockCustomRegions(),
    ]
  }
  const payload = await apiRequest<LaravelPaginator<ApiRegion>>('/admin/regions', { signal })

  return payload.data
}

type WilayahInput = { dusun: string; kampung: string; rt: string; rw: string }

/**
 * Creates a new Dusun/RW/RT/Kampung combination for the customer form's
 * region pickers. The backend models Dusun -> RW -> RT as a real parent
 * chain, so in real mode this resolves (or creates) each existing level
 * before creating the RT leaf that actually carries the Kampung name.
 */
export async function createWilayah(input: WilayahInput): Promise<void> {
  const dusun = input.dusun.trim()
  const rw = input.rw.trim()
  const rt = input.rt.trim()
  const kampung = input.kampung.trim()

  if (appEnvironment.useMockApi) {
    const customRegions = readMockCustomRegions()
    customRegions.push({
      dusun,
      households: 0,
      id: 100000 + customRegions.length + 1,
      is_assigned: false,
      kampung,
      name: `${rt} - ${kampung}`,
      rt,
      rw,
    })
    window.localStorage.setItem('pamsimas.mock.regions.custom.v1', JSON.stringify(customRegions))
    return
  }

  const parents = (await apiRequest<{ data: Array<{ dusun_name?: string | null; id: number; name: string; type: 'dusun' | 'rw' }> }>('/admin/regions/parents')).data

  let dusunEntry = parents.find((item) => item.type === 'dusun' && item.name.toLowerCase() === dusun.toLowerCase())
  if (!dusunEntry) {
    const created = await apiRequest<{ data: { id: number } }>('/admin/regions', {
      body: JSON.stringify({ name: dusun, type: 'dusun' }),
      method: 'POST',
    })
    dusunEntry = { id: created.data.id, name: dusun, type: 'dusun' }
  }

  let rwEntry = parents.find((item) => item.type === 'rw' && item.dusun_name?.toLowerCase() === dusun.toLowerCase() && item.name.toLowerCase() === rw.toLowerCase())
  if (!rwEntry) {
    const created = await apiRequest<{ data: { id: number } }>('/admin/regions', {
      body: JSON.stringify({ name: rw, parent_id: dusunEntry.id, type: 'rw' }),
      method: 'POST',
    })
    rwEntry = { dusun_name: dusun, id: created.data.id, name: rw, type: 'rw' }
  }

  await apiRequest('/admin/regions', {
    body: JSON.stringify({ code: rt, kampung, name: rt, parent_id: rwEntry.id, type: 'rt' }),
    method: 'POST',
  })
}

function readMockCustomRegions(): ApiRegion[] {
  try {
    const stored = window.localStorage.getItem('pamsimas.mock.regions.custom.v1')
    return stored ? JSON.parse(stored) as ApiRegion[] : []
  } catch {
    return []
  }
}

export async function getAdminOfficers(signal?: AbortSignal): Promise<Officer[]> {
  if (appEnvironment.useMockApi) return mockOfficerRepository.list()
  const payload = await apiRequest<LaravelPaginator<LaravelOfficer>>('/admin/officers', { signal })

  return payload.data.map(mapLaravelOfficer)
}

export async function createAdminOfficer(input: Officer, photo?: Blob | null): Promise<Officer> {
  if (appEnvironment.useMockApi) return mockOfficerRepository.save(input)
  const payload = await apiRequest<LaravelOfficer & { temporary_password?: string }>('/admin/officers', {
    body: toOfficerFormData(input, photo),
    method: 'POST',
  }, false)

  return { ...mapLaravelOfficer(payload), temporaryPassword: payload.temporary_password }
}

/** New temporary password for a reader (shown once); closes their sessions. */
export async function resetAdminOfficerPassword(officer: Officer): Promise<string> {
  if (appEnvironment.useMockApi) throw new Error('No disponible en modo de prueba.')
  const backendId = officer.backendId ?? Number(officer.id.replace(/\D/g, ''))
  const response = await apiRequest<{ temporary_password: string }>(`/admin/officers/${backendId}/reset-password`, {
    headers: { 'Idempotency-Key': `reset-password-${backendId}-${Date.now()}` },
    method: 'POST',
  })

  return response.temporary_password
}

/** `caFingerprint` null + `urlPublica` = dirección pública con certificado público (QR sin huella). */
export type OfficerPairingCode = { caFingerprint: string | null; code: string; expiresAt: string; urlPublica: string | null }
export type PairingMode = { modo: 'publico' | 'red_local' | 'sin_configurar'; urlPublica: string | null }

/** Cómo empareja los celulares este servidor: se pregunta ANTES de pedir un código (no se gasta uno inútil). */
export async function getPairingMode(): Promise<PairingMode> {
  if (appEnvironment.useMockApi) throw new Error('No disponible en modo de prueba.')
  const response = await apiRequest<{ modo: PairingMode['modo']; url_publica: string | null }>('/admin/emparejamiento')

  return { modo: response.modo, urlPublica: response.url_publica }
}

/** Código de un solo uso (QR) para conectar el celular del lector con la app (APK). Vale unos minutos. */
export async function createOfficerPairingCode(officer: Officer): Promise<OfficerPairingCode> {
  if (appEnvironment.useMockApi) throw new Error('No disponible en modo de prueba.')
  const backendId = officer.backendId ?? Number(officer.id.replace(/\D/g, ''))
  const response = await apiRequest<{ ca_fingerprint: string | null; code: string; expires_at: string; url_publica: string | null }>(`/admin/officers/${backendId}/pairing-code`, { method: 'POST' })

  return { caFingerprint: response.ca_fingerprint, code: response.code, expiresAt: response.expires_at, urlPublica: response.url_publica }
}

export async function updateAdminOfficer(input: Officer, photo?: Blob | null): Promise<Officer> {
  if (appEnvironment.useMockApi) return mockOfficerRepository.save(input)
  const backendId = input.backendId ?? Number(input.id.replace(/\D/g, ''))
  const payload = await apiRequest<LaravelOfficer>(`/admin/officers/${backendId}`, {
    body: toOfficerFormData(input, photo, true),
    method: 'POST',
  }, false)

  return mapLaravelOfficer(payload)
}

export async function getAdminOfficerDetail(officer: Officer, signal?: AbortSignal): Promise<AdminOfficerDetail> {
  if (appEnvironment.useMockApi) {
    const totalBill = officer.customers * 45000
    return {
      officer,
      readings: [],
      summary: { customers: officer.customers, pendingReadings: officer.customers, recordedReadings: 0, totalBill },
    }
  }

  type LaravelOfficerDetail = LaravelOfficer & {
    readings?: Array<{
      current_meter: number
      customer_code: string | null
      customer_name: string | null
      has_photo?: boolean
      id: number
      ocr_value?: number | null
      period: string
      previous_meter: number
      recorded_at: string | null
      usage: number
    }>
    summary?: {
      customers: number
      pending_readings?: number
      recorded_readings?: number
      total_bill: number
    }
  }
  const backendId = officer.backendId ?? Number(officer.id.replace(/\D/g, ''))
  const response = await apiRequest<{ data: LaravelOfficerDetail }>(`/admin/officers/${backendId}`, { signal })
  const payload = response.data

  return {
    officer: mapLaravelOfficer(payload),
    readings: (payload.readings ?? []).map((reading) => ({
      currentMeter: reading.current_meter,
      customerCode: reading.customer_code ?? '-',
      customerName: reading.customer_name ?? '-',
      hasPhoto: Boolean(reading.has_photo),
      id: reading.id,
      ocrValue: reading.ocr_value ?? null,
      period: reading.period,
      previousMeter: reading.previous_meter,
      recordedAt: reading.recorded_at,
      usage: reading.usage,
    })),
    summary: {
      customers: payload.summary?.customers ?? payload.customers_count,
      pendingReadings: Number(payload.summary?.pending_readings ?? 0),
      recordedReadings: Number(payload.summary?.recorded_readings ?? 0),
      totalBill: Number(payload.summary?.total_bill ?? 0),
    },
  }
}

export async function getPublicMapSettings(signal?: AbortSignal): Promise<PublicMapSettings> {
  if (appEnvironment.useMockApi) return mockPublicRepository.getMap()
  const payload = await publicRequest<LaravelDashboardResponse | LaravelPublicMap>('/publik/map', { signal })
  const mapData = ('data' in payload ? payload.data : payload) as LaravelPublicMap

  return mapLaravelPublicMap(mapData)
}

export async function getPublicSummary(signal?: AbortSignal): Promise<PublicSummary> {
  if (appEnvironment.useMockApi) {
    const customers = await apiService.customers.list(signal)
    const activeCustomers = customers.filter((customer) => customer.status !== 'Nonaktif')
    const servedAreas = Array.from(new Set(activeCustomers.map((customer) => customer.area.split('/')[0]?.trim()).filter(Boolean))).sort()
    const overdue = activeCustomers.filter((customer) => customer.status === 'Menunggak').length

    return {
      activeCustomers: activeCustomers.length,
      overduePercentage: activeCustomers.length > 0 ? Math.round((overdue / activeCustomers.length) * 100) : 0,
      servedAreas,
    }
  }

  const response = await publicRequest<{ data: { active_customers: number; overdue_percentage: number; served_areas: string[] } }>('/publik/summary', { signal })
  return {
    activeCustomers: response.data.active_customers,
    overduePercentage: response.data.overdue_percentage,
    servedAreas: response.data.served_areas,
  }
}

export async function getPublicFaqs(signal?: AbortSignal): Promise<PublicFaqItem[]> {
  if (appEnvironment.useMockApi) {
    try {
      const stored = window.localStorage.getItem('pamsimas.mock.system.faqs.v1')
      if (stored) return JSON.parse(stored) as PublicFaqItem[]
      const seed = publicFaq.flatMap((group) => group.items).map((faq, index) => ({ ...faq, id: `mock-${index + 1}` }))
      window.localStorage.setItem('pamsimas.mock.system.faqs.v1', JSON.stringify(seed))
      return seed
    } catch {
      return publicFaq.flatMap((group) => group.items).map((faq, index) => ({ ...faq, id: `mock-${index + 1}` }))
    }
  }

  const response = await publicRequest<{ data: Array<{ answer: string; category?: string; id: number; question: string }> }>('/publik/faqs', { signal })
  return response.data.map((faq) => ({ ...faq, id: String(faq.id) }))
}

export async function savePublicFaqs(faqs: PublicFaqItem[]): Promise<PublicFaqItem[]> {
  if (appEnvironment.useMockApi) {
    window.localStorage.setItem('pamsimas.mock.system.faqs.v1', JSON.stringify(faqs))
    return faqs
  }

  const response = await apiRequest<{ data: Array<{ answer: string; category?: string; id: number; question: string }> }>('/admin/settings/faqs', {
    body: JSON.stringify({
      faqs: faqs.map((faq) => ({
        answer: faq.answer,
        category: faq.category ?? 'General',
        id: /^\d+$/.test(faq.id) ? Number(faq.id) : undefined,
        question: faq.question,
      })),
    }),
    method: 'PUT',
  })

  return response.data.map((faq) => ({ ...faq, id: String(faq.id) }))
}

export async function savePublicMapSettings(input: PublicMapSettings, imageFile?: File | null): Promise<PublicMapSettings> {
  if (appEnvironment.useMockApi) {
    const nextSettings = imageFile ? { ...input, image: URL.createObjectURL(imageFile) } : input
    return mockPublicRepository.saveMap(nextSettings)
  }
  const formData = new FormData()
  formData.append('_method', 'PATCH')
  formData.append('title', input.title)
  formData.append('description', input.description)
  formData.append('map_note', input.mapNote)
  formData.append('coverage', input.coverage)
  formData.append('status', input.status === 'Perlu Perhatian' ? 'perhatian' : 'normal')
  formData.append('contact_label', input.contactLabel)
  formData.append('contact_whatsapp', input.contactWhatsapp)
  formData.append('guide_title', input.guideTitle)
  formData.append('guide_description', input.guideDescription)
  input.guideSteps.forEach((step, index) => formData.append(`guide_steps[${index}]`, step))

  if (imageFile) {
    formData.append('map_image', imageFile, imageFile.name)
  }

  const payload = await apiRequest<LaravelDashboardResponse | LaravelPublicMap>('/admin/public-map', {
    body: formData,
    method: 'POST',
  }, false)
  const mapData = ('data' in payload ? payload.data : payload) as LaravelPublicMap

  return mapLaravelPublicMap(mapData)
}

export async function getPublicProfileContent(signal?: AbortSignal): Promise<{
  members: PublicMember[]
  profile: PublicProfileContent
  serviceCards: PublicServiceCard[]
}> {
  if (appEnvironment.useMockApi) return mockPublicRepository.getProfile()
  const payload = await publicRequest<LaravelDashboardResponse | LaravelProfile>('/publik/profile', { signal })
  const profileData = ('data' in payload ? payload.data : payload) as LaravelProfile

  return mapLaravelPublicProfile(profileData)
}

export async function savePublicProfileContent(input: {
  members: PublicMember[]
  profile: PublicProfileContent
  serviceCards: PublicServiceCard[]
}): Promise<{
  members: PublicMember[]
  profile: PublicProfileContent
  serviceCards: PublicServiceCard[]
}> {
  if (appEnvironment.useMockApi) return mockPublicRepository.saveProfile(input)
  const formData = new FormData()
  formData.append('_method', 'PATCH')
  formData.append('address', input.profile.address)
  formData.append('contact_whatsapp', input.profile.contactWhatsapp)
  formData.append('description', input.profile.description)
  formData.append('established', input.profile.established)
  formData.append('footer_contact_label', input.profile.contactLabel)
  formData.append('name', input.profile.name)
  formData.append('office_hours_days', input.profile.officeHoursDays)
  formData.append('office_hours_time', input.profile.officeHoursTime)
  formData.append('title', input.profile.title)
  input.serviceCards.forEach((card, index) => {
    formData.append(`service_cards[${index}][desc]`, card.desc)
    formData.append(`service_cards[${index}][icon]`, card.icon)
    formData.append(`service_cards[${index}][title]`, card.title)
  })
  const filledMembers = input.members.filter((member) =>
    Boolean(member.name.trim() || member.role.trim() || member.description.trim() || member.image),
  )

  await Promise.all(filledMembers.map(async (member, index) => {
    formData.append(`members[${index}][description]`, member.description)
    formData.append(`members[${index}][name]`, member.name)
    formData.append(`members[${index}][position]`, member.role)
    formData.append(`members[${index}][sort_order]`, String(index + 1))
    if (/^\d+$/.test(member.id)) formData.append(`members[${index}][id]`, member.id)
    if (member.image?.startsWith('data:')) {
      formData.append(`members[${index}][photo]`, await dataUrlToBlob(member.image), `integrante-${index + 1}.png`)
    }
  }))

  const payload = await apiRequest<LaravelDashboardResponse | LaravelProfile>('/admin/profile', {
    body: formData,
    method: 'POST',
  }, false)
  const profileData = ('data' in payload ? payload.data : payload) as LaravelProfile

  return mapLaravelPublicProfile(profileData)
}

export async function getSystemSettings(signal?: AbortSignal): Promise<SystemSettings> {
  const fallback = getDefaultSystemSettings()
  if (appEnvironment.useMockApi) {
    try {
      const stored = window.localStorage.getItem('pamsimas.mock.system.settings.v1')
      return stored ? { ...fallback, ...JSON.parse(stored) as Partial<SystemSettings> } : fallback
    } catch {
      return fallback
    }
  }

  const response = await apiRequest<{ data: { active_tariff?: { admin_fee?: number | string; water_rate_per_m3?: number | string }; payment_methods?: PaymentMethodPayload[]; receipt_logo?: { data_uri?: string; is_custom?: boolean }; settings?: Record<string, unknown> } }>('/admin/settings', { signal })
  const settings = response.data.settings ?? {}
  const billing = (settings.billing_period ?? {}) as { due_day?: number; month?: number; year?: number }
  const baseTariff = (settings.base_tariff ?? {}) as { admin_fee?: number; water_rate_per_m3?: number }
  const signatory = (settings.receipt_signatory ?? {}) as { name?: string; title?: string }
  const tariff = response.data.active_tariff ?? {}

  return {
    activeMonth: MONTH_NAMES[(billing.month ?? new Date().getMonth() + 1) - 1] ?? MONTH_NAMES[0],
    activeYear: String(billing.year ?? 2026),
    // The API sends decimals ("3000.00"); pesos are shown as integers.
    adminFee: String(Number(tariff.admin_fee ?? baseTariff.admin_fee ?? 5000)),
    dueDate: String(billing.due_day ?? 25),
    lateFee: String(settings.late_fee ?? 2000),
    meterDrums: String(settings.meter_drums ?? 5),
    paymentMethods: mapPaymentMethods(response.data.payment_methods),
    receiptLayout: mapReceiptLayout(settings.receipt_layout as ReceiptLayoutPayload | undefined),
    receiptLogoIsCustom: Boolean(response.data.receipt_logo?.is_custom),
    receiptLogoUrl: response.data.receipt_logo?.data_uri ?? '',
    signatoryName: signatory.name ?? '',
    signatoryTitle: signatory.title ?? '',
    waterRate: String(Number(tariff.water_rate_per_m3 ?? baseTariff.water_rate_per_m3 ?? 3000)),
  }
}

export async function saveSystemSettings(settings: SystemSettings): Promise<SystemSettings> {
  if (appEnvironment.useMockApi) {
    window.localStorage.setItem('pamsimas.mock.system.settings.v1', JSON.stringify(settings))
    return settings
  }

  const month = MONTH_NAMES.indexOf(settings.activeMonth) + 1
  await apiRequest('/admin/settings', {
    body: JSON.stringify({
      settings: {
        base_tariff: { admin_fee: Number(settings.adminFee), water_rate_per_m3: Number(settings.waterRate) },
        billing_period: { due_day: Number(settings.dueDate), month: month > 0 ? month : 1, year: Number(settings.activeYear) },
        late_fee: Number(settings.lateFee),
        meter_drums: Number(settings.meterDrums) || 5,
        payment_methods: Object.fromEntries(settings.paymentMethods.map((method) => [method.code, method.enabled])),
        receipt_layout: toReceiptLayoutPayload(settings.receiptLayout),
        receipt_signatory: { name: settings.signatoryName, title: settings.signatoryTitle },
      },
    }),
    method: 'PATCH',
  })

  return getSystemSettings()
}

export const RECEIPT_LOGO_MAX_BYTES = 1024 * 1024

/** Upload a PNG/JPG receipt logo (max 1 MB). Returns refreshed settings. */
export async function uploadReceiptLogo(file: File): Promise<SystemSettings> {
  if (!['image/png', 'image/jpeg'].includes(file.type)) throw new Error('El logo debe ser una imagen PNG o JPG.')
  if (file.size > RECEIPT_LOGO_MAX_BYTES) throw new Error('El logo no puede pesar más de 1 MB.')

  if (appEnvironment.useMockApi) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(new Error('No se pudo leer la imagen.'))
      reader.readAsDataURL(file)
    })
    const next = { ...await getSystemSettings(), receiptLogoIsCustom: true, receiptLogoUrl: dataUrl }
    window.localStorage.setItem('pamsimas.mock.system.settings.v1', JSON.stringify(next))
    return next
  }

  const formData = new FormData()
  formData.append('logo', file)
  await apiRequest('/admin/settings/receipt-logo', { body: formData, method: 'POST' }, false)
  return getSystemSettings()
}

/** Go back to the generic logo. Already printed receipts keep theirs. */
export async function removeReceiptLogo(): Promise<SystemSettings> {
  if (appEnvironment.useMockApi) {
    const next = { ...await getSystemSettings(), receiptLogoIsCustom: false, receiptLogoUrl: '' }
    window.localStorage.setItem('pamsimas.mock.system.settings.v1', JSON.stringify(next))
    return next
  }

  await apiRequest('/admin/settings/receipt-logo', { method: 'DELETE' })
  return getSystemSettings()
}

export async function getAdminAccount(signal?: AbortSignal): Promise<AdminAccount> {
  const fallback: AdminAccount = { avatar: 'AU', email: 'admin@acueducto.local', gender: 'Perempuan', name: 'Administrador', photo: '', username: 'admin' }
  if (appEnvironment.useMockApi) {
    try {
      const stored = window.localStorage.getItem('pamsimas.mock.admin.account.v1')
      return stored ? { ...fallback, ...JSON.parse(stored) as Partial<AdminAccount> } : fallback
    } catch {
      return fallback
    }
  }

  const response = await apiRequest<{ data: { avatar?: string | null; email: string; gender?: string | null; name: string; photo_url?: string | null; username: string } }>('/admin/account', { signal })
  return {
    avatar: response.data.avatar ?? makeInitials(response.data.name),
    email: response.data.email,
    gender: response.data.gender === 'laki-laki' ? 'Laki-laki' : 'Perempuan',
    name: response.data.name,
    photo: response.data.photo_url ?? '',
    username: response.data.username,
  }
}

export async function saveAdminAccount(account: AdminAccount): Promise<AdminAccount> {
  if (appEnvironment.useMockApi) {
    window.localStorage.setItem('pamsimas.mock.admin.account.v1', JSON.stringify(account))
    return account
  }

  const formData = new FormData()
  formData.append('_method', 'PATCH')
  formData.append('avatar', account.avatar)
  formData.append('email', account.email)
  formData.append('gender', account.gender.toLowerCase())
  formData.append('name', account.name)
  formData.append('username', account.username)
  if (account.photo.startsWith('data:')) {
    formData.append('photo', await dataUrlToBlob(account.photo), 'admin-profile.png')
  }

  const response = await apiRequest<{ data: { avatar?: string | null; email: string; gender?: string | null; name: string; photo_url?: string | null; username: string } }>('/admin/account', {
    body: formData,
    method: 'POST',
  }, false)
  return {
    avatar: response.data.avatar ?? makeInitials(response.data.name),
    email: response.data.email,
    gender: response.data.gender === 'laki-laki' ? 'Laki-laki' : 'Perempuan',
    name: response.data.name,
    photo: response.data.photo_url ?? '',
    username: response.data.username,
  }
}

export async function apiRequest<T = unknown>(path: string, init: RequestInit = {}, isJson = true): Promise<T> {
  const token = await getAdminToken()
  let response = await requestWithToken(path, token, init, isJson)

  if (response.status === 401) {
    window.localStorage.removeItem(TOKEN_KEY)
    response = await requestWithToken(path, await getAdminToken(), init, isJson)
  }

  if (response.status === 423) {
    // Temporary/default password: the app shows the change-password screen.
    markPasswordChangeRequired()
    throw new Error('Debe cambiar su contraseña antes de continuar.')
  }

  if (response.status === 403) {
    // A stale/cross-tab session token (e.g. a petugas token left over in
    // shared localStorage) authenticates fine but fails the admin role
    // check. Clear it so the app falls back to the login screen instead of
    // repeating the same 403 on every admin request.
    logout()
    const message = 'Esta sesión no es de administrador o ya no es válida. Inicie sesión como administrador.'
    window.dispatchEvent(new CustomEvent('pamsimas:session-invalid', { detail: message }))
    throw new Error(message)
  }

  if (!response.ok) {
    const message = await parseApiError(response)
    throw new Error(message)
  }

  return await response.json() as T
}

/** Authenticated binary download (e.g. a payment proof) as an object URL. */
export async function fetchAdminBlobUrl(path: string): Promise<string> {
  const response = await requestWithToken(path, await getAdminToken(), {}, false)
  if (!response.ok) throw new Error(await parseApiError(response))
  return URL.createObjectURL(await response.blob())
}

async function requestWithToken(path: string, token: string, init: RequestInit = {}, isJson = true) {
  return await fetch(`${appEnvironment.apiBaseUrl}${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      ...(isJson ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  })
}

async function publicRequest<T = unknown>(path: string, init: RequestInit = {}, isJson = true): Promise<T> {
  const response = await fetch(`${appEnvironment.apiBaseUrl}${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(isJson ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  })

  if (!response.ok) {
    const message = await parseApiError(response)
    throw new Error(message)
  }

  return await response.json() as T
}

async function getAdminToken(): Promise<string> {
  const existingToken = getSession()?.token ?? window.localStorage.getItem(TOKEN_KEY)

  if (existingToken) {
    return existingToken
  }

  throw new Error('No se encontró la sesión. Inicie sesión de nuevo.')
}

function normalizeDashboardSummary(summary: DashboardSummaryPayload): DashboardSummary {
  const payment = summary.payment ?? {}
  const cashAccounts = summary.cash_accounts ?? summary.cashAccounts ?? {}

  return {
    activities: (summary.activity_logs ?? []).map((activity) => ({
      action: activity.action ?? 'activity',
      actorName: activity.actor_name ?? 'System',
      description: activity.description ?? '-',
      id: activity.id,
      loggedAt: activity.logged_at ?? '',
    })),
    activeCustomers: summary.active_customers ?? summary.activeCustomers ?? 0,
    pendingDeposits: summary.pending_deposits ?? summary.pendingDeposits ?? 0,
    monthlyExpenses: summary.monthly_expenses ?? summary.monthlyExpenses ?? 0,
    payment: {
      paidPercentage: payment.paid_percentage ?? payment.paidPercentage ?? 0,
      unpaidPercentage: payment.unpaid_percentage ?? payment.unpaidPercentage ?? 0,
    },
    cashAccounts: {
      cash: cashAccounts.cash ?? 0,
      qris: cashAccounts.qris ?? 0,
    },
    accounts: (summary.accounts ?? []).map((account) => ({ balance: account.balance ?? 0, name: account.name ?? '-', type: account.type ?? '' })),
    collectedThisMonth: summary.collected_this_month ?? 0,
    unpaidBills: summary.unpaid_bills ?? 0,
    periodLabel: summary.period_label ?? summary.periodLabel ?? 'Periodo actual',
    billingWindow: {
      dueDay: summary.billing_window?.due_day ?? 25,
      isOverdue: summary.billing_window?.is_overdue ?? false,
      lateFee: summary.billing_window?.late_fee ?? 0,
      periodEnd: summary.billing_window?.period_end ?? '',
      periodStart: summary.billing_window?.period_start ?? '',
    },
  }
}

function mapLaravelOfficer(officer: LaravelOfficer): Officer {
  const areas = officer.regions.map((region) => formatRegionArea(region))

  return {
    area: areas[0] ?? '-',
    areas,
    backendId: officer.id,
    customers: officer.customers_count,
    dusun: Array.from(new Set(officer.regions.map((region) => region.dusun))).join(', '),
    id: officer.officer_code,
    kampung: officer.regions.map((region) => region.kampung).join(', '),
    name: officer.name,
    phone: officer.phone,
    photoUrl: officer.photo_url ?? undefined,
    regionIds: officer.regions.map((region) => region.id),
    rt: officer.regions.map((region) => region.rt).join(', '),
    rw: Array.from(new Set(officer.regions.map((region) => region.rw))).join(', '),
    status: officer.status === 'aktif' ? 'Aktif' : 'Nonaktif',
    username: officer.username,
  }
}

function toOfficerFormData(input: Officer, photo?: Blob | null, isUpdate = false) {
  const formData = new FormData()
  const regionIds = input.regionIds ?? []

  if (isUpdate) {
    formData.append('_method', 'PATCH')
  }

  formData.append('name', input.name)
  formData.append('username', input.username)
  formData.append('phone', input.phone)
  formData.append('status', input.status === 'Aktif' ? 'aktif' : 'nonaktif')
  regionIds.forEach((regionId) => formData.append('region_ids[]', String(regionId)))

  if (photo) {
    formData.append('photo', photo, 'petugas-cropped.png')
  }

  return formData
}

function formatRegionArea(region: ApiRegion) {
  return `${region.dusun} / ${region.rw} / ${region.rt} - ${region.kampung}`
}

function mapLaravelPublicMap(mapData: LaravelPublicMap): PublicMapSettings {
  return {
    contactLabel: mapData.contact_label ?? '',
    contactWhatsapp: mapData.contact_whatsapp ?? '',
    coverage: mapData.coverage ?? '',
    description: mapData.description ?? '',
    guideDescription: mapData.guide_description ?? '',
    guideSteps: mapData.guide_steps ?? [],
    guideTitle: mapData.guide_title ?? '',
    image: mapData.map_image_url ?? '',
    mapNote: mapData.map_note ?? '',
    status: mapData.status === 'perhatian' ? 'Perlu Perhatian' : 'Sistem Normal',
    title: mapData.title ?? '',
  }
}

function mapLaravelPublicProfile(profileData: LaravelProfile) {
  const serviceCardsSource = profileData.service_cards?.length ? profileData.service_cards : defaultPublicServiceCards
  const serviceCards = serviceCardsSource.slice(0, 3).map((card, index) => ({
    desc: card.desc ?? '',
    icon: card.icon ?? 'drop',
    title: card.title ?? `Servicio ${index + 1}`,
  }))
  const members: PublicMember[] = Array.isArray(profileData.members)
    ? profileData.members.map((member, index) => ({
      description: member.description ?? '',
      id: String(member.id ?? `member-${index + 1}`),
      image: member.photo_url ?? undefined,
      name: member.name ?? `Integrante ${index + 1}`,
      role: member.position ?? 'Cargo',
    }))
    : []

  return {
    members,
    profile: {
      address: profileData.address ?? '',
      contactLabel: profileData.footer_contact_label ?? '',
      contactWhatsapp: profileData.contact_whatsapp ?? '',
      description: profileData.description ?? '',
      established: profileData.established ?? '',
      name: profileData.name ?? '',
      officeHoursDays: profileData.office_hours_days ?? '',
      officeHoursTime: profileData.office_hours_time ?? '',
      title: profileData.title ?? '',
    },
    serviceCards,
  }
}

function getDefaultSystemSettings(): SystemSettings {
  const today = new Date()

  return {
    activeMonth: MONTH_NAMES[today.getMonth()] ?? MONTH_NAMES[0],
    activeYear: String(today.getFullYear()),
    adminFee: '5000',
    dueDate: '25',
    lateFee: '2000',
    meterDrums: '5',
    paymentMethods: [],
    receiptLayout: DEFAULT_RECEIPT_LAYOUT,
    receiptLogoIsCustom: false,
    receiptLogoUrl: '',
    signatoryName: 'Nombre del representante',
    signatoryTitle: 'Presidente de la junta',
    waterRate: '3000',
  }
}

function mapCustomerBillDetail(bill: {
  amount: number
  base_amount: number
  deposit_id?: number | null
  invoice_number: string
  late_fee: number
  meter_current: number
  meter_previous: number
  paid_at?: string | null
  payment_method?: string | null
  period: string
  print_status: string
  status: string
  usage: number
}): CustomerBillDetail {
  return {
    amount: Number(bill.amount),
    baseAmount: Number(bill.base_amount),
    depositId: bill.deposit_id,
    invoiceNumber: bill.invoice_number,
    lateFee: Number(bill.late_fee),
    meterCurrent: bill.meter_current,
    meterPrevious: bill.meter_previous,
    paidAt: bill.paid_at,
    paymentMethod: bill.payment_method,
    period: bill.period,
    printStatus: bill.print_status,
    status: bill.status,
    usage: bill.usage,
  }
}

async function dataUrlToBlob(dataUrl: string) {
  return await (await fetch(dataUrl)).blob()
}

function makeInitials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')
}

async function parseApiError(response: Response) {
  try {
    const payload = await response.json() as { message?: string; errors?: Record<string, string[]> }
    const firstError = payload.errors ? Object.values(payload.errors).flat()[0] : undefined

    return firstError ?? payload.message ?? `Error del servidor (${response.status})`
  } catch {
    return `Error del servidor (${response.status})`
  }
}
