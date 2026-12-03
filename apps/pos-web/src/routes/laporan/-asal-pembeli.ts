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
  return Math.min(100, Math.max(2, Math.round((revenue * 100) / max)))
}

/**
 * The scale of the bars: the largest CHOSEN source (g68-05), so "Tidak diisi", often most of a first month, does not
 * shrink the real sources to slivers. "Tidak diisi" gets no bar on that scale (g68b-04: a bar cut at full width made
 * Rp1,56 jt look as long as Rp25.000); it shows its share of the omzet in words instead (`unsetShare`).
 */
export function barScale(rows: SourceRow[]): number {
  const chosen = rows.filter((r) => r.source !== 'unset').map((r) => r.revenue)
  const max = Math.max(0, ...chosen)
  return max > 0 ? max : Math.max(0, ...rows.map((r) => r.revenue))
}

/** "Tidak diisi" as words: its share of the period's omzet, "kurang dari 1%" for a sliver, never a bar. */
export function unsetShare(revenue: number, total: number): string {
  if (total <= 0 || revenue <= 0) return '0% dari omzet'
  const pct = Math.round((revenue * 100) / total)
  return pct < 1 ? 'kurang dari 1% dari omzet' : `${pct}% dari omzet`
}

/** "58 penjualan" where there is room, "58" on a phone next to the amount (verdict note on design 68). */
export const salesText = (n: number, short: boolean) => (short ? String(n) : `${n} penjualan`)
