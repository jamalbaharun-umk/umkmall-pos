import { formatInt, formatPercent, formatRupiah, type StatDelta } from '@lapak/ui/primitives'

// Pure wording of the dashboard widgets (design feature 35). pos-api computes every figure (sums, averages, percent
// changes, order); these only choose words and labels, and cap a list for the card.

export type Period = 'today' | 'week' | 'month' | 'year'

export const PERIODS: {
  value: Period
  label: string
  /** "dari kemarin" */
  previous: string
  /** The comparison is made over the same stretch of the period before, so the tile says so. */
  sameSpan: string
  /** The hero's label: "Penjualan hari ini". */
  heading: string
  /** The trend card's title: what it draws. */
  trend: string
}[] = [
  {
    value: 'today',
    label: 'Hari ini',
    previous: 'kemarin',
    sameSpan: 'kemarin sampai jam ini',
    heading: 'Penjualan hari ini',
    trend: 'Penjualan 7 hari',
  },
  {
    value: 'week',
    label: 'Minggu ini',
    previous: 'minggu lalu',
    sameSpan: 'minggu lalu sampai hari yang sama',
    heading: 'Penjualan minggu ini',
    trend: 'Penjualan 8 minggu',
  },
  {
    value: 'month',
    label: 'Bulan ini',
    previous: 'bulan lalu',
    sameSpan: 'bulan lalu sampai tanggal yang sama',
    heading: 'Penjualan bulan ini',
    trend: 'Penjualan 6 bulan',
  },
  {
    value: 'year',
    label: 'Tahun ini',
    previous: 'tahun lalu',
    sameSpan: 'tahun lalu sampai tanggal yang sama',
    heading: 'Penjualan tahun ini',
    trend: 'Penjualan 3 tahun',
  },
]

export const periodInfo = (p: Period) => PERIODS.find((x) => x.value === p)!

const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

/** The label under one trend bucket, from its first store date `YYYY-MM-DD` (no timezone shift): Rab 10, 10 Nov, Nov, 2026. */
export function trendLabel(period: Period, from: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(from)
  if (!m) return from
  const [, y, mo, d] = m
  if (period === 'year') return y
  if (period === 'month') return MONTHS[Number(mo) - 1]
  if (period === 'week') return `${Number(d)} ${MONTHS[Number(mo) - 1]}`
  // A day bucket carries its date as well as its weekday ("Sen 30"), so "Rab" is not asked to be told apart.
  return `${DAYS[new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d))).getUTCDay()]} ${Number(d)}`
}

/**
 * The change a tile writes ("naik 23% dari kemarin"). `percent` and `count` are the server's; null = nothing in the
 * period before, which the tile words as a hint instead.
 */
export function deltaOf(period: Period, change: number | null, unit: 'percent' | 'count' = 'percent'): StatDelta | undefined {
  if (change === null) return undefined
  return { value: change, unit, label: `dari ${periodInfo(period).sameSpan}` }
}

export const noComparison = (period: Period) => `Belum ada data ${periodInfo(period).previous}`

/**
 * R8-02: a count change against nothing ("naik 36 dari kemarin sampai jam ini" when that stretch had no sale) reads as
 * growth. With no transaction in the stretch before there is nothing to compare: no delta, and the tile says so.
 */
export function countDeltaOf(period: Period, change: number | null, previousCount: number): StatDelta | undefined {
  return previousCount === 0 ? undefined : deltaOf(period, change, 'count')
}

export const noCountComparison = (previousCount: number): string | undefined =>
  previousCount === 0 ? 'Belum ada pembanding' : undefined

/**
 * The line under the hero: the whole period before as its own number ("Kemarin seharian"), and the same stretch the
 * percent was taken over, so an owner asking "kemarin berapa?" at 04:00 is never answered with a part-day Rp0.
 */
export function previousLine(period: Period, full: number, sofar: number): string {
  const name = periodInfo(period).previous
  const cap = name.charAt(0).toUpperCase() + name.slice(1)
  if (full === sofar) return `${cap}: ${formatRupiah(full)}`
  // R8 r8-o-10: "kemarin sampai jam ini: Rp0" beside the full day read as "zero or two million?".
  const span = periodInfo(period).sameSpan
  return sofar === 0
    ? `${cap} seluruhnya: ${formatRupiah(full)} · belum ada penjualan ${span}`
    : `${cap} seluruhnya: ${formatRupiah(full)} · ${span}: ${formatRupiah(sofar)}`
}

/** Money tile values; the dashboard writes full rupiah in a figure and short rupiah only on an axis or a title. */
export const money = formatRupiah

export function peakText(peak: { hour: number; sales: number } | null): string {
  return peak
    ? `Paling ramai jam ${peak.hour} (${formatRupiah(peak.sales)}). Makin gelap makin ramai.`
    : 'Belum ada penjualan hari ini.'
}

/** Only a positive part is a slice of the bar; the server's order (largest first) is kept. */
export function mixParts<T extends { value: number }>(parts: T[]): T[] {
  return parts.filter((p) => p.value > 0)
}

/** At most five bars in a card (design rule); the server already sent them largest first. */
export const CARD_ROWS = 5
export const topRows = <T>(rows: T[]): T[] => rows.slice(0, CARD_ROWS)

export function agingFooter(total: number, customers: number): string {
  return `Total ${formatRupiah(total)} · ${customers} pelanggan.`
}

export function lowStockFooter(total: number, shown: number): string {
  return total > shown ? `Menampilkan ${shown} dari ${total} produk yang perlu diisi.` : `${total} produk perlu diisi.`
}

export const expensesFooter = (total: number) => `Total ${formatRupiah(total)}.`

/** True when a trend has nothing to draw: every bucket is zero in sales. */
export const trendIsEmpty = (trend: { sales: number; salesCount: number }[]) =>
  trend.every((b) => b.sales === 0 && b.salesCount === 0)

const WEEKDAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']

/**
 * "Naik 5% dibanding Selasa lalu": today against the same weekday a week ago, as an extra line beside the
 * comparison with yesterday (L8-06). `today` is the store date `YYYY-MM-DD`; null when there is nothing to compare.
 */
export function weekdayComparison(today: string, change: number | null): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today)
  if (!m || change === null) return null
  const day = WEEKDAYS[new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay()]
  if (change === 0) return `Sama dengan ${day} lalu`
  return `${change > 0 ? 'Naik' : 'Turun'} ${Math.abs(change)}% dibanding ${day} lalu`
}

/** Design 80: the purple field's note, the change in words ("naik 12% dari kemarin sampai jam ini"); never colour alone. */
export function deltaWords(delta: StatDelta | undefined): string | undefined {
  if (!delta) return undefined
  const abs = Math.abs(delta.value)
  const amount = (delta.unit ?? 'percent') === 'percent' ? formatPercent(abs) : formatInt(abs)
  const words = delta.value > 0 ? `naik ${amount}` : delta.value < 0 ? `turun ${amount}` : 'tetap'
  return delta.label ? `${words} ${delta.label}` : words
}

/**
 * Design 80's yellow highlight: the ONE thing on the dashboard to act on now, or nothing. Kasbon past its due date
 * comes first (money owed to the store), then products that ran out, then products running low. Built from the
 * figures the cards already load (receivables aging and low stock), so it never says more than they do.
 */
export type HighlightPick = { title: string; body: string; link: { to: string; label: string; search?: { stock: 'low' } } }

export function pickHighlight(
  aging: { buckets: { key: string; amount: number }[] } | null,
  stock: { out: number; low: number } | null,
): HighlightPick | null {
  const overdue = (aging?.buckets ?? []).filter((b) => b.key !== 'not_due').reduce((sum, b) => sum + b.amount, 0)
  if (overdue > 0)
    return {
      title: `Kasbon lewat jatuh tempo ${formatRupiah(overdue)}`,
      body: 'Tagih pelanggan yang sudah lewat waktunya.',
      link: { to: '/laporan/kasbon', label: 'Lihat kasbon' },
    }
  if (stock && stock.out > 0)
    return {
      title: `${stock.out} produk habis`,
      body: 'Isi stoknya supaya tetap bisa dijual.',
      link: { to: '/catalog/products', label: 'Lihat produk', search: { stock: 'low' } },
    }
  if (stock && stock.low > 0)
    return {
      title: `${stock.low} produk hampir habis`,
      body: 'Belanja sebelum stoknya habis.',
      link: { to: '/catalog/products', label: 'Lihat produk', search: { stock: 'low' } },
    }
  return null
}
