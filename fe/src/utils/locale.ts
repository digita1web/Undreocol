/**
 * Single source of truth for locale, currency and date formatting, and for
 * the Spanish labels of status codes.
 *
 * Status codes coming from the API / database ('lunas', 'Sudah Dicatat',
 * 'Menunggu Verifikasi', 'verified'...) are part of the contract inherited
 * from PAMSIMAS and are compared in business logic, so they are NOT renamed.
 * They are translated only when shown, through statusLabel().
 */

export const APP_LOCALE = 'es-CO'
export const APP_TIME_ZONE = 'America/Bogota'
export const CURRENCY_SYMBOL = '$'

const numberFormat = new Intl.NumberFormat(APP_LOCALE, { maximumFractionDigits: 0 })

/**
 * «Hoy» en Colombia como AAAA-MM-DD. NUNCA usar new Date().toISOString().slice(0, 10): eso es la
 * fecha de Londres (UTC) y desde las 7 p. m. ya es mañana (un gasto del 31 de diciembre caería en
 * el informe de enero). Se calcula con la zona de Bogotá aunque el reloj de Windows esté en otra.
 */
export function todayInColombia(now: Date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { day: '2-digit', month: '2-digit', timeZone: APP_TIME_ZONE, year: 'numeric' }).format(now)
}

/** 12500 -> "$ 12.500" (no decimals; the peso has no cents in practice). */
export function formatMoney(value: number | null | undefined) {
  return `${CURRENCY_SYMBOL} ${numberFormat.format(Math.round(Number(value) || 0))}`
}

/** 12500 -> "12.500" */
export function formatNumber(value: number | null | undefined) {
  return numberFormat.format(Number(value) || 0)
}

function toDate(value: Date | string | number) {
  if (value instanceof Date) return value
  // Plain "YYYY-MM-DD" is parsed by JS as UTC midnight, which in Bogotá
  // (UTC-5) shows as the previous day. Treat it as a local calendar date.
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T12:00:00`)
  return new Date(value)
}

function safeFormat(value: Date | string | number | null | undefined, options: Intl.DateTimeFormatOptions) {
  if (value === null || value === undefined || value === '') return '-'
  const date = toDate(value)
  if (Number.isNaN(date.getTime())) return '-'
  return new Intl.DateTimeFormat(APP_LOCALE, { timeZone: APP_TIME_ZONE, ...options }).format(date)
}

/** "19 nov 2026" */
export function formatDate(value: Date | string | number | null | undefined) {
  return safeFormat(value, { dateStyle: 'medium' })
}

/** "19 de noviembre de 2026" */
export function formatLongDate(value: Date | string | number | null | undefined) {
  return safeFormat(value, { dateStyle: 'long' })
}

/** "19 nov 2026, 2:30 p. m." */
export function formatDateTime(value: Date | string | number | null | undefined) {
  return safeFormat(value, { dateStyle: 'medium', timeStyle: 'short' })
}

export const MONTH_NAMES_ES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']

/** (2026, 11) -> "Noviembre 2026" */
export function formatMonthYear(year: number, month: number) {
  const name = MONTH_NAMES_ES[month - 1]
  return name ? `${name} ${year}` : '-'
}

/** "2026-11" -> "Noviembre 2026" */
export function formatPeriod(period: string | null | undefined) {
  const match = /^(\d{4})-(\d{2})/.exec(period ?? '')
  return match ? formatMonthYear(Number(match[1]), Number(match[2])) : '-'
}

const STATUS_LABELS: Record<string, string> = {
  // Customer / bill
  Aktif: 'Activo',
  aktif: 'Activo',
  Nonaktif: 'Inactivo',
  nonaktif: 'Inactivo',
  Menunggak: 'En mora',
  menunggak: 'En mora',
  Lunas: 'Pagado',
  lunas: 'Pagado',
  'Belum Lunas': 'Pendiente',
  belum_lunas: 'Pendiente',
  'Belum Membayar': 'Sin pagar',
  'Belum Bayar': 'Sin pagar',
  'Sudah Membayar': 'Pagó (por entregar)',
  'Belum Ada Tagihan': 'Sin factura',
  sudah_input_meter: 'Lectura registrada',
  menunggu_verifikasi: 'En verificación',
  ditolak: 'Rechazado',
  // Meter
  'Sudah Dicatat': 'Lectura registrada',
  'Belum Dicatat': 'Sin lectura',
  'Terinput Meter': 'Lectura registrada',
  'pending-sync': 'Guardada en el celular',
  'Belum Input Meter': 'Sin lectura',
  // Deposits (entregas del lector)
  'Belum Disetorkan': 'Por entregar',
  'Belum Diserahkan': 'Por entregar',
  'Menunggu Verifikasi': 'En verificación',
  Menunggu: 'Pendiente',
  Pending: 'Pendiente',
  Diverifikasi: 'Verificado',
  Terverifikasi: 'Verificado',
  'Sudah Diverifikasi': 'Verificado',
  Ditolak: 'Rechazado',
  pending: 'Pendiente',
  verified: 'Verificado',
  rejected: 'Rechazado',
  // Receipts
  'Sudah Dicetak': 'Impreso',
  'Belum Dicetak': 'Sin imprimir',
  queued: 'En cola',
  printed: 'Impreso',
  cancelled: 'Anulado',
  // Expenses
  draft: 'Borrador',
  Draft: 'Borrador',
  posted: 'Registrado',
  Diposting: 'Registrado',
  voided: 'Anulado',
  Dibatalkan: 'Anulado',
  Publik: 'Público',
  'Khusus Admin': 'Solo administración',
  // Payment methods
  Tunai: 'Efectivo',
  tunai: 'Efectivo',
  Transfer: 'Transferencia',
  // Gender (DB enum laki-laki / perempuan)
  'Laki-laki': 'Hombre',
  Perempuan: 'Mujer',
  // Public map / complaints
  'Sistem Normal': 'Servicio normal',
  'Perlu Perhatian': 'Requiere atención',
  Baru: 'Nuevo',
  Diproses: 'En proceso',
  Selesai: 'Resuelto',
  // Misc
  YA: 'SÍ',
  TIDAK: 'NO',
  normal: 'Normal',
  Normal: 'Normal',
}

/** Spanish label for a status code; unknown values are shown unchanged. */
export function statusLabel(code: string | null | undefined) {
  if (!code) return '-'
  return STATUS_LABELS[code] ?? code
}

export const COUNTRY_CALLING_CODE = '57'

/**
 * Normalises a Colombian phone number for https://wa.me/<number>.
 * "300 123 4567", "+57 300-123-4567", "573001234567" -> "573001234567".
 * Returns '' when the input has no digits.
 */
export function toWhatsappNumber(value: string | null | undefined) {
  const digits = (value ?? '').replace(/\D/g, '')
  if (!digits) return ''
  if (digits.startsWith(COUNTRY_CALLING_CODE) && digits.length === 12) return digits
  if (digits.length === 10 && digits.startsWith('3')) return `${COUNTRY_CALLING_CODE}${digits}`
  return digits
}

/** Celular colombiano de 10 dígitos (3XXXXXXXXX); acepta +57, espacios y guiones. null si no es válido. */
export function normalizeColombianPhone(value: string | null | undefined): string | null {
  let digits = (value ?? '').replace(/\D+/g, '')
  if (digits.length === 12 && digits.startsWith(COUNTRY_CALLING_CODE)) digits = digits.slice(2)
  return /^3\d{9}$/.test(digits) ? digits : null
}
