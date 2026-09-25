/**
 * Helpers bersama untuk periode tagihan (format "YYYY-MM").
 *
 * Aturan yang dipakai di semua fitur Admin & Petugas:
 * - Setiap dropdown periode selalu menampilkan mulai dari bulan mulai
 *   beroperasi (Agustus 2026) sampai bulan berjalan yang sedang dipakai
 *   (dan otomatis ikut bertambah setiap bulan baru).
 * - Jika data riil (meter/tagihan/setoran) ternyata sudah ada sebelum
 *   Agustus 2026, rentang diperluas ke data terkecil tersebut.
 * - Periode lain yang ada di data (mis. pre-billing periode depan) tetap
 *   ikut tampil meski di luar rentang.
 */

export const MONTH_NAMES = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']

export const DEFAULT_MIN_PERIOD = '2026-08'

/** Periode bulan berjalan, format "YYYY-MM". */
export function currentPeriod(): string {
  const date = new Date()
  return toPeriodValue(date)
}

/** Ubah Date menjadi "YYYY-MM". */
export function toPeriodValue(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

/** Parse "YYYY-MM" menjadi Date hari pertama bulan tsb, atau null bila invalid. */
export function parsePeriod(period: string): Date | null {
  if (!period || !/^\d{4}-\d{2}$/.test(period)) return null
  const [year, month] = period.split('-').map(Number)
  return new Date(year, month - 1, 1)
}

export function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1)
}

/** Label ramah-baca, contoh: "September 2026". */
export function formatPeriodLabel(period?: string | null): string {
  const parsed = parsePeriod(period ?? '')
  if (!parsed) return '—'
  return new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(parsed)
}

export type BuildPeriodOptionsInput = {
  /** Periode acuan (biasanya periode aktif/bulan berjalan). Default: bulan berjalan. */
  anchorPeriod?: string
  /** Batas bawah minimum. Default: Agustus 2026. */
  minPeriod?: string
  /** Berapa bulan ke depan yang ikut ditampilkan (pre-billing/catch-up). Default: 1. */
  monthsForward?: number
  /** Periode ekstra dari data riil yang selalu dimunculkan. */
  includeKnown?: string[]
}

export type PeriodOption = { label: string; value: string }

/**
 * Bangun daftar periode urut terbaru-dulu:
 * dari min(data terkecil, minPeriod) sampai anchorPeriod + monthsForward,
 * plus semua includeKnown yang berada di luar rentang.
 */
export function buildPeriodOptions(input: BuildPeriodOptionsInput = {}): PeriodOption[] {
  const anchor = parsePeriod(input.anchorPeriod ?? '') ?? new Date()
  const floor = parsePeriod(input.minPeriod ?? DEFAULT_MIN_PERIOD) ?? parsePeriod(DEFAULT_MIN_PERIOD)!
  const knownDates = (input.includeKnown ?? [])
    .map(parsePeriod)
    .filter((date): date is Date => date !== null)

  // Pilih batas mulai paling awal: data riil terkecil ATAU batas bawah Agustus.
  const earliestData = knownDates.length > 0
    ? new Date(Math.min(...knownDates.map((date) => date.getTime())))
    : null
  const start = earliestData && earliestData < floor ? earliestData : floor

  const forward = Number.isFinite(input.monthsForward) ? Math.max(0, (input.monthsForward ?? 1)) : 1
  const end = addMonths(anchor, forward)

  const periods: string[] = []
  for (let date = start; date <= end; date = addMonths(date, 1)) {
    periods.push(toPeriodValue(date))
  }

  const seen = new Set(periods)
  for (const date of knownDates) {
    const value = toPeriodValue(date)
    if (!seen.has(value)) {
      periods.push(value)
      seen.add(value)
    }
  }

  return periods.sort((left, right) => right.localeCompare(left)).map((value) => ({ label: formatPeriodLabel(value), value }))
}