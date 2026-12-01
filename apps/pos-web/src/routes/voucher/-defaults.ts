// F9-04: a new voucher needs only a name, a code and the cut. The quota and the dates start filled in.

/**
 * pos-api's highest quota. A blank quota is sent as this, and the list says "Tanpa batas" for it: no store hands out a
 * voucher anywhere near this often, so a quota that started here reads as unlimited even after many uses.
 */
export const UNLIMITED_KUOTA = 1_000_000
const UNLIMITED_FROM = 900_000

export const isUnlimitedKuota = (kuota: number) => Number.isFinite(kuota) && kuota >= UNLIMITED_FROM

const STORE_TZ = 'Asia/Jakarta'

/** The store's calendar day `days` from today, 'YYYY-MM-DD' (today = 0); the date field's format. */
export function storeDay(days: number, now = new Date()): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: STORE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  const [y, m, d] = today.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}
