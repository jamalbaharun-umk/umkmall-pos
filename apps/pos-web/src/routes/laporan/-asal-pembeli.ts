// V3-08 (design 68) "Omzet per asal pembeli": pure parts of the report screen, tested apart.

export type SourceRow = { source: string; label: string; sales: number; revenue: number }
export type BuyerSourceReport = {
  from: string
  to: string
  totals: { sales: number; revenue: number; withSource: number }
  rows: SourceRow[]
}
export type SourcePeriod = 'this_month' | 'last_month'

export const SOURCE_PERIODS: { value: SourcePeriod; label: string }[] = [
  { value: 'this_month', label: 'Bulan ini' },
  { value: 'last_month', label: 'Bulan lalu' },
]

export const asSourcePeriod = (v: unknown): SourcePeriod => (v === 'last_month' ? 'last_month' : 'this_month')

/** `today` is the store's date (YYYY-MM-DD): this month up to today, or the whole of last month. */
export function periodRange(period: SourcePeriod, today: string): { from: string; to: string } {
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7))
  const pad = (n: number) => String(n).padStart(2, '0')
  if (period === 'this_month') return { from: `${y}-${pad(m)}-01`, to: today }
  const py = m === 1 ? y - 1 : y
  const pm = m === 1 ? 12 : m - 1
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate()
  return { from: `${py}-${pad(pm)}-01`, to: `${py}-${pad(pm)}-${pad(last)}` }
}

/** Nothing to show: no sale carries a source in the period (the "Tidak diisi" ones alone are not a report). */
export const isEmptyReport = (r: BuyerSourceReport) => r.totals.withSource === 0

/** Bar width in percent of the largest revenue; a source with sales keeps a sliver so it is never invisible. */
export function barWidth(revenue: number, max: number): number {
  if (max <= 0 || revenue <= 0) return 0
  return Math.max(2, Math.round((revenue * 100) / max))
}

/** "58 penjualan" where there is room, "58" on a phone next to the amount (verdict note on design 68). */
export const salesText = (n: number, short: boolean) => (short ? String(n) : `${n} penjualan`)
