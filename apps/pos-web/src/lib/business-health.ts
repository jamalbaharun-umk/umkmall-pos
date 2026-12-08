// "Kesehatan usaha" (design 72): pos-api computes every figure and status against the written standard; these only
// say them in everyday Indonesian, the same words on the page, the dashboard card and the CSV's labels.
import { formatDay } from './expiry'
import { rupiah } from './rupiah'

export type HealthStatus = 'healthy' | 'attention' | 'fix' | 'not_enough_data' | 'not_applicable'
export type MetricKey =
  | 'bad_kasbon'
  | 'old_stock'
  | 'net_profit'
  | 'margin'
  | 'sales_trend'
  | 'recording_days'
  | 'record_completeness'
export type HealthPeriod = '6' | '12' | 'all'

export type HealthMetric = {
  key: MetricKey
  label: string
  status: HealthStatus
  statusLabel: string
  basis: 'official' | 'pos'
  valueBps: number | null
}
export type HealthMonth = {
  month: string
  from: string
  to: string
  partial: boolean
  revenue: number
  cost: number
  grossProfit: number
  shrinkage: number
  expenses: number
  netProfit: number
  marginBps: number | null
  recordingDays: number
  calendarDays: number
  openDays: number
}
export type Health = {
  definitionsVersion: string
  timezone: string
  today: string
  from: string
  to: string
  months: number
  overall: HealthStatus
  overallLabel: string
  history: { firstSaleDay: string | null; days: number; enough: boolean; daysUntilEnough: number; sixMonths: boolean }
  metrics: HealthMetric[]
  /** Absent on the dashboard's summary. */
  monthly?: HealthMonth[]
  totals: { revenue: number; grossProfit: number; netProfit: number; marginBps: number | null }
  basis: {
    statusMonths: number
    lastThree: { month: string; netProfit: number }[]
    recentRevenue: number | null
    previousRevenue: number | null
  }
  margin: { recentBps: number | null; averageBps: number | null; lossProducts?: number }
  stock: {
    value: number
    items: number
    oldValue: number
    oldProducts: number
    oldDays: number
    aging: { days: number; value: number; products: number }[]
    daysOfStock: number | null
  }
  kasbon: {
    remaining: number
    openCount: number
    late: number
    lateCount: number
    bad: number
    badCount: number
    badDays: number
    averageDaysToPay: number | null
    settledCount: number
    buckets: { current: number; late1To90: number; late91To120: number; late121To180: number; lateOver180: number }
  }
  recording: { days: number; openDays: number; windowDays: number; closedWeekdays: number[] }
  dataQuality: {
    revenueByMethod: { cash: number; debit: number; wallet: number; online: number; kasbon: number }
    revenue: number
    salesCount: number
    manualPriceCount: number
    voidCount: number
    windowDays: number
  }
  position: { asOf: string; storeCash: number; stock: number; kasbon: number; supplierDebt: number }
}
export type HealthProducts = {
  rows: {
    productId: string
    name: string
    sales: number
    cost: number
    grossProfit: number
    marginBps: number | null
    costMissing: boolean
  }[]
  rowCount: number
  page: number
  perPage: number
}

export const PERIODS: { value: HealthPeriod; label: string }[] = [
  { value: '6', label: '6 bulan' },
  { value: '12', label: '12 bulan' },
  { value: 'all', label: 'Sejak mulai pakai' },
]
export const periodOf = (v: unknown): HealthPeriod => (v === '12' || v === 'all' ? v : '6')

export const STATUS_TONE: Record<HealthStatus, 'success' | 'warning' | 'danger' | 'light'> = {
  healthy: 'success',
  attention: 'warning',
  fix: 'danger',
  not_enough_data: 'light',
  not_applicable: 'light',
}

/** A share in basis points as a whole percent: 3000 → "30%"; a share above 0 that rounds to 0 is "kurang dari 1%". */
export const pct = (bps: number) => (bps > 0 && bps < 50 ? 'kurang dari 1%' : `${Math.round(bps / 100)}%`)
/** A margin in basis points as rupiah per Rp100 of sales: 2400 → "Rp24". */
const per100 = (bps: number) => `Rp${Math.abs(Math.round(bps / 100))}`

/** "6 bulan terakhir, sampai 8 Des 2026" / "Sejak mulai pakai, sampai 8 Des 2026". */
export function periodText(period: HealthPeriod, today: string): string {
  const head = period === 'all' ? 'Sejak mulai pakai' : `${period} bulan terakhir`
  return `${head}, sampai ${formatDay(today)}`
}

/** The three written bands of each measure, the same order everywhere, and where the rule comes from. */
export const BANDS: Record<MetricKey, { healthy: string; attention: string; fix: string; source: string }> = {
  bad_kasbon: {
    healthy: 'di bawah 5%.',
    attention: '5% sampai 10%.',
    fix: 'di atas 10%.',
    source:
      'Acuan: cara bank menilai kredit macet (lebih dari 90 hari). Dinilai penuh bila sisa kasbon minimal Rp500.000 dan minimal 3 kasbon belum lunas; di bawah itu paling buruk Perlu perhatian.',
  },
  old_stock: {
    healthy: 'di bawah 5%.',
    attention: '5% sampai 15%.',
    fix: 'di atas 15%.',
    source:
      'Acuan: aturan POS. Dinilai penuh bila nilai stok minimal Rp1.000.000 dan minimal 10 jenis barang berstok; di bawah itu paling buruk Perlu perhatian.',
  },
  net_profit: {
    healthy: 'untung 3 bulan berturut-turut.',
    attention: 'rugi 1 dari 3 bulan.',
    fix: 'rugi 2 atau 3 bulan.',
    source: 'Acuan: cara bank menilai kemampuan bayar.',
  },
  margin: {
    healthy: 'naik, atau turun kurang dari Rp3.',
    attention: 'turun Rp3 sampai Rp8.',
    fix: 'turun lebih dari Rp8 atau rugi.',
    source: 'Acuan: aturan POS, dibanding rata-rata 12 bulan toko sendiri.',
  },
  sales_trend: {
    healthy: 'naik, atau turun kurang dari 5%.',
    attention: 'turun 5% sampai 20%.',
    fix: 'turun lebih dari 20%.',
    source: 'Acuan: aturan POS, 3 bulan terakhir dibanding 3 bulan sebelumnya.',
  },
  recording_days: {
    healthy: '80% atau lebih.',
    attention: '50% sampai 79%.',
    fix: 'di bawah 50%.',
    source:
      'Acuan: aturan POS. Hari tutup mingguan (misalnya tiap Minggu) bisa diatur di Pengaturan toko dan tidak dihitung.',
  },
  record_completeness: {
    healthy: '100% jualan punya harga modal.',
    attention: '95% sampai 99% jualan.',
    fix: 'di bawah 95% jualan.',
    source: 'Acuan: aturan POS.',
  },
}

const NOT_APPLICABLE: Partial<Record<MetricKey, string>> = {
  bad_kasbon: 'Toko ini tidak punya kasbon, jadi ukuran ini tidak dinilai dan tidak ikut status keseluruhan.',
  old_stock: 'Belum ada barang berstok, jadi tidak dinilai.',
}

/** The big line and the line under it of one measure, in everyday words. */
export function metricText(m: HealthMetric, h: Health, period: HealthPeriod): { value: string; detail: string } {
  if (m.status === 'not_applicable')
    return { value: '', detail: NOT_APPLICABLE[m.key] ?? 'Ukuran ini tidak dinilai untuk toko ini.' }
  const enough = m.status !== 'not_enough_data'
  const months = period === 'all' ? 'sejak mulai pakai' : `dalam ${period} bulan`
  switch (m.key) {
    case 'bad_kasbon':
      return {
        value: m.valueBps == null ? 'Belum ada kasbon' : `${pct(m.valueBps)} dari sisa kasbon`,
        detail:
          h.kasbon.badCount === 0
            ? 'Tidak ada kasbon yang telat lebih dari 90 hari.'
            : `${h.kasbon.badCount} kasbon telat lebih dari 90 hari, total ${rupiah(h.kasbon.bad)}.`,
      }
    case 'old_stock':
      return {
        value: m.valueBps == null ? 'Belum ada stok' : `${pct(m.valueBps)} dari nilai stok`,
        detail:
          h.stock.oldValue === 0
            ? 'Semua barang berstok laku dalam 180 hari terakhir.'
            : `Stok senilai ${rupiah(h.stock.oldValue)} tidak laku 180 hari.`,
      }
    case 'net_profit': {
      const losses = h.basis.lastThree.filter((r) => r.netProfit < 0).length
      const total = h.totals.netProfit
      return {
        value: !enough || h.basis.lastThree.length < 3
          ? 'Butuh 3 bulan penuh'
          : losses === 0
            ? 'Untung 3 bulan berturut-turut'
            : `Rugi ${losses} dari 3 bulan terakhir`,
        detail:
          total >= 0
            ? `Untung setelah biaya toko ${rupiah(total)} ${months}.`
            : `Rugi setelah biaya toko ${rupiah(-total)} ${months}.`,
      }
    }
    case 'margin': {
      const recent = h.margin.recentBps
      const value =
        recent == null
          ? 'Butuh 3 bulan penuh'
          : recent < 0
            ? `Rugi ${per100(recent)} dari tiap Rp100`
            : `Untung ${per100(recent)} dari tiap Rp100`
      const drop = m.valueBps
      const detail =
        drop == null
          ? 'Dibandingkan setelah ada 6 bulan penuh.'
          : Math.round(drop / 100) === 0
            ? 'Sama dengan rata-rata 12 bulan toko Anda.'
            : drop > 0
              ? `Turun ${per100(drop)} dibanding rata-rata 12 bulan toko Anda.`
              : `Naik ${per100(drop)} dibanding rata-rata 12 bulan toko Anda.`
      return { value, detail }
    }
    case 'sales_trend': {
      const change = m.valueBps
      return {
        value: `${rupiah(h.totals.revenue)} ${months}`,
        detail:
          change == null
            ? 'Dibandingkan setelah ada 6 bulan penuh.'
            : Math.round(change / 100) === 0
              ? 'Hasil jualan 3 bulan terakhir sama dengan 3 bulan sebelumnya.'
              : `Hasil jualan 3 bulan terakhir ${change > 0 ? 'naik' : 'turun'} ${pct(Math.abs(change))} dari 3 bulan sebelumnya.`,
      }
    }
    case 'recording_days':
      return {
        value: m.valueBps == null ? 'Belum ada hari buka' : `${pct(m.valueBps)} hari buka ada jualan`,
        detail: `${h.recording.days} dari ${h.recording.openDays} hari buka dalam ${h.recording.windowDays} hari terakhir. Terus catat semua jualan supaya angkanya bisa dipercaya.`,
      }
    case 'record_completeness':
      return {
        value: m.valueBps == null ? 'Belum ada jualan' : `${pct(m.valueBps)} jualan punya harga modal`,
        detail:
          m.valueBps === 10000
            ? 'Semua barang terjual punya harga modal.'
            : 'Ada barang terjual tanpa harga modal, jadi untungnya terlihat lebih besar. Isi harga modal di Produk.',
      }
  }
}

const RANK: Record<HealthStatus, number> = { fix: 0, attention: 1, healthy: 2, not_enough_data: 3, not_applicable: 4 }

/** The measure the card leads with: the worst one that needs work, or null when every judged one is healthy. */
export function worstMetric(h: Health): HealthMetric | null {
  const judged = h.metrics.filter((m) => m.status === 'fix' || m.status === 'attention')
  return judged.sort((a, b) => RANK[a.status] - RANK[b.status])[0] ?? null
}

/** The card's one sentence: the worst measure's figure and detail, or that all judged measures are healthy. */
export function headline(h: Health, period: HealthPeriod): string {
  const w = worstMetric(h)
  if (!w) return 'Semua ukuran yang dinilai sehat.'
  const t = metricText(w, h, period)
  // "Kasbon macet 30% dari sisa kasbon." reads well with the name; the other figures say what they are themselves.
  if (w.key === 'bad_kasbon' || w.key === 'old_stock') return `${w.label} ${t.value}. ${t.detail}`
  if (w.key === 'sales_trend') return t.detail
  return `${t.value}. ${t.detail}`
}

/** "1 perlu diperbaiki, 1 perlu perhatian, 5 sehat" (parts with none left out). */
export function countLine(metrics: HealthMetric[]): string {
  const count = (s: HealthStatus) => metrics.filter((m) => m.status === s).length
  const parts: string[] = []
  if (count('fix')) parts.push(`${count('fix')} perlu diperbaiki`)
  if (count('attention')) parts.push(`${count('attention')} perlu perhatian`)
  if (count('healthy')) parts.push(`${count('healthy')} sehat`)
  if (count('not_applicable')) parts.push(`${count('not_applicable')} tidak dipakai`)
  return parts.join(', ')
}

/** Less than 3 months of sales: "Toko baru mulai mencatat 41 hari lalu. Tersisa 49 hari lagi." */
export function historyText(h: Health['history']): string {
  if (!h.firstSaleDay) return 'Toko belum mencatat penjualan.'
  return `Toko baru mulai mencatat ${h.days} hari lalu. Tersisa ${h.daysUntilEnough} hari lagi.`
}

/** "6 bulan 12 hari" since the first sale (store calendar dates). */
export function historyLength(first: string | null, today: string): string {
  if (!first) return 'Belum ada'
  const [y1, m1, d1] = first.split('-').map(Number)
  const [y2, m2, d2] = today.split('-').map(Number)
  let months = (y2 - y1) * 12 + (m2 - m1)
  let days = d2 - d1
  if (days < 0) {
    months -= 1
    // Days left in the month of the last whole month, then into this one.
    days += new Date(Date.UTC(y2, m2 - 1, 0)).getUTCDate()
  }
  if (months <= 0) return `${days + 1} hari`
  return days === 0 ? `${months} bulan` : `${months} bulan ${days} hari`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
/** "2026-11" → "Nov 26". */
export const monthLabel = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`

/** A whole percent of a part of the whole; null when the whole is 0. */
export function shareOf(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part * 100) / whole) : null
}

/** "Rp38" / "Rugi Rp4" per Rp100 of one product's sales; "Belum ada" without sales. */
export function productMargin(bps: number | null): string {
  if (bps == null) return 'Belum ada'
  return bps < 0 ? `Rugi ${per100(bps)}` : per100(bps)
}

export function productProfit(p: HealthProducts['rows'][number]): string {
  return p.grossProfit < 0 ? `Rugi ${rupiah(-p.grossProfit)}` : rupiah(p.grossProfit)
}

export const WEEKDAYS: { value: number; label: string }[] = [
  { value: 1, label: 'Senin' },
  { value: 2, label: 'Selasa' },
  { value: 3, label: 'Rabu' },
  { value: 4, label: 'Kamis' },
  { value: 5, label: 'Jumat' },
  { value: 6, label: 'Sabtu' },
  { value: 7, label: 'Minggu' },
]
