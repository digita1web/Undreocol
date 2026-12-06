/** «26012680» → «26 012680» (como viene impresa en el medidor Rain Meter). */
export function formatSerial(serial: string | null | undefined): string {
  const s = (serial ?? '').replace(/\D+/g, '')
  return s.length === 8 ? `${s.slice(0, 2)} ${s.slice(2)}` : s
}
