import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import { unsoldDaysOf, type Unsold, type UnsoldDays } from '@/lib/unsold'
import type { KasbonDetail, KasbonFilter, KasbonReport, KasbonSummary } from './-kasbon'
import { periodRange, type BuyerSourceReport, type SourcePeriod } from './-asal-pembeli'
import type { OrderTypeReport } from './-jenis-pesanan'
import { asPromoSearch, chosenWindow, futureStartError, type Promo, type PromoResult, type PromoSearch } from './-hasil-promosi'
import { perPageFor } from '@/lib/paging.server'
import type { CashierSummary } from './-reports'

// Server functions for U5 reports. pos-api computes every number (integer rupiah); these only relay.

export type Metrics = {
  salesCount: number
  grossSales: number
  discount: number
  voucher: number
  tax: number
  revenue: number
  cost: number
  grossProfit: number
  // UMK-1993: cash rounding, its own figure outside revenue and gross profit
  rounding: number
}
export type Period = 'today' | 'week' | 'month' | 'year'
export type Dashboard = { period: Period; timezone: string; from: string; to: string; current: Metrics; previous: Metrics }
export type Kind = 'sales' | 'products' | 'shifts' | 'purchasing'
export type Report = {
  from: string
  to: string
  timezone: string
  truncated?: boolean
  rows: Record<string, string | number | null>[]
  totals: Record<string, number>
  /** Sales report: everyone with a row in the range, for the cashier filter. */
  cashiers?: { id: string; name: string }[]
  /** Product report (R10 a8-15): the store's categories, the one picked, and the sum of the rows shown. */
  categories?: { id: string; name: string }[]
  category?: { id: string; name: string } | null
  rowTotals?: { qty: number; sales: number; cost: number; grossProfit: number }
  /** One page (design 71): the rows of the whole table, its page, and figures pos-api took from every row. */
  rowCount?: number
  page?: number
  perPage?: number
  cashierNames?: string[]
  cashierSummary?: CashierSummary[]
}
export type FieldErrors = Record<string, string>
export type Failure = { ok: false; status: number; error: string; errors?: FieldErrors }
export type Result<T> = { ok: true; data: T } | Failure

/** The 403 message of every report route; the report screens show the shared no-access page for it (F9-06). */
export const REPORT_FORBIDDEN = 'Anda tidak punya izin melihat laporan.'
const ERRORS: Record<number, string> = {
  403: REPORT_FORBIDDEN,
}
const OFFLINE = 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.'

/** pos-api answers 422 as `{ message, errors: { field: message } }` in Indonesian: pass both through, nothing else. */
async function failure(res: Response, fallback: string): Promise<Failure> {
  if (res.status === 422) {
    const body = (await res.json().catch(() => null)) as { message?: unknown; errors?: unknown } | null
    const errors = body?.errors && typeof body.errors === 'object' ? (body.errors as FieldErrors) : undefined
    const error = typeof body?.message === 'string' ? body.message : 'Periksa kembali isian Anda'
    return { ok: false, status: 422, error, errors }
  }
  return { ok: false, status: res.status, error: ERRORS[res.status] ?? fallback }
}

async function load<T>(path: string): Promise<Result<T>> {
  const res = await api(path).catch((e: unknown) => {
    if (isRedirect(e)) throw e // session ended: let the router send the user to sign in
    return null
  })
  if (!res) return { ok: false, status: 0, error: OFFLINE }
  if (!res.ok) return failure(res, 'Gagal memuat laporan, coba lagi.')
  return { ok: true, data: (await res.json()) as T }
}

export const loadDashboard = createServerFn()
  .validator((p: Period) => p)
  .handler(({ data }) => load<Dashboard>(`/reports/dashboard?period=${encodeURIComponent(data)}`))

/** A report for `from..to`; with neither date, today in the store's timezone. Bad dates go to pos-api, which names them. */
export const loadReport = createServerFn()
  .validator(
    (d: { kind: Kind; from?: string; to?: string; cashier?: string; category?: string; page?: number; perPage?: number; shiftCashier?: string }) => d,
  )
  .handler(async ({ data }) => {
    let { from, to } = data
    if (from === undefined && to === undefined) {
      const s = await load<{ timezone: string }>('/reports/settings')
      if (!s.ok) return s
      from = to = new Intl.DateTimeFormat('en-CA', { timeZone: s.data.timezone }).format(new Date())
    }
    const query = new URLSearchParams({ from: from ?? '', to: to ?? '' })
    if (data.cashier && data.kind === 'sales') query.set('cashier', data.cashier)
    if (data.category && data.kind === 'products') query.set('category', data.category)
    // Design 71 rule 5: the screen asks one page; Cetak asks without `page` for every row.
    if (data.page) {
      query.set('page', String(data.page))
      query.set('perPage', String(perPageFor(data.perPage)))
      if (data.shiftCashier && data.kind === 'shifts') query.set('shiftCashier', data.shiftCashier)
    }
    return load<Report>(`/reports/${data.kind}?${query}`)
  })

/** R10 r10-a8-02 "Tidak laku 30 hari" on Laporan produk, for one category or all. */
export const loadUnsold = createServerFn()
  .validator((d: { category?: string; days: UnsoldDays }) => ({ category: d.category, days: unsoldDaysOf(d.days) }))
  .handler(({ data }) => {
    const q = new URLSearchParams({ days: String(data.days) })
    if (data.category) q.set('category', data.category)
    return load<Unsold>(`/reports/unsold?${q}`)
  })

export const loadSettings = createServerFn().handler(() => load<{ timezone: string }>('/reports/settings'))

export type ProfitLossFigures = {
  from: string
  to: string
  revenue: number
  tax: number
  cost: number
  grossProfit: number
  /** UMK-2072: batch cost of the units approved stock opnames took out, less their surplus in the period, floor 0. */
  shrinkage: number
  expenses: number
  netProfit: number
  rounding: number
  supplierPayments: number
}
export type ProfitLoss = {
  period: 'today' | 'week' | 'month' | null
  from: string
  to: string
  taxIncluded: boolean
  labels: Record<
    'revenue' | 'cost' | 'grossProfit' | 'shrinkage' | 'expenses' | 'netProfit' | 'tax' | 'rounding' | 'supplierPayments',
    string
  >
  current: ProfitLossFigures
  previous: ProfitLossFigures
  netProfitChange: number
  // UMK-2130: products sold this period with no cost (their cost counted Rp0).
  costMissing: { products: number }
  topExpenses: { category: string; label: string; total: number; count: number }[]
}

/** The simple profit and loss report (needs reports.view). */
export const loadProfitLoss = createServerFn()
  .validator((p: 'today' | 'week' | 'month') => p)
  .handler(({ data }) => load<ProfitLoss>(`/reports/profit-loss?period=${encodeURIComponent(data)}`))

/**
 * The dashboard widgets' read-only routes (UMK-1972), by path: only `/reports/widgets/<name>`,
 * `/reports/receivables/aging` and (UMK-2126) `/recipes/cost-alerts`, with a plain query string. The typed wrappers are in `-dashboard/api.ts`.
 */
type WidgetJson = string | number | boolean | null | WidgetJson[] | { [key: string]: WidgetJson }
export const loadWidget = createServerFn()
  .validator((path: string) => {
    if (!/^\/(reports\/(widgets\/[a-z-]+|receivables\/aging)|recipes\/cost-alerts)(\?[A-Za-z0-9=&_-]*)?$/.test(path)) throw new Error('Alamat tidak dikenal')
    return path
  })
  .handler(({ data }) => load<WidgetJson>(data))

/** UMK-1964 "Laporan kasbon": summary and the customers who still owe (needs reports.view). */
/** One page of "Laporan kasbon" (design 71 rule 5): the summary over every customer, the rows of one page. */
export const loadKasbonPage = createServerFn()
  .validator((d: { filter: KasbonFilter; page?: number; perPage?: number }) => d)
  .handler(({ data }) =>
    load<KasbonReport & { rowCount: number; page: number; perPage: number }>(
      `/reports/receivables?filter=${encodeURIComponent(data.filter)}&page=${data.page ?? 1}&perPage=${perPageFor(data.perPage)}`,
    ),
  )

export const loadKasbon = createServerFn()
  .validator((f: KasbonFilter) => f)
  .handler(({ data }) => load<KasbonReport>(`/reports/receivables?filter=${encodeURIComponent(data)}`))

/** One customer's open kasbon with their payments; 404 when the customer is not this store's. */
export const loadKasbonCustomer = createServerFn()
  .validator((memberId: string) => memberId)
  .handler(({ data }) => load<KasbonDetail>(`/reports/receivables/customers/${encodeURIComponent(data)}`))

/** The dashboard card "Piutang belum dibayar". */
export const loadKasbonSummary = createServerFn().handler(() => load<KasbonSummary>('/reports/receivables/summary'))

export { rupiah } from '@/components/page'

/** V3-08 "Omzet per asal pembeli": the period's dates come from the store's today (its timezone). */
/** The store's date (YYYY-MM-DD) in its own time zone, Asia/Jakarta when the zone cannot be read. */
async function storeToday(): Promise<string> {
  const s = await load<{ timezone: string }>('/reports/settings')
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: s.ok ? s.data.timezone : 'Asia/Jakarta' }).format(new Date())
  } catch {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
  }
}

// UMK-2385 design 76: revenue without tax per order type and ojol app, this month or last.
export const loadOrderTypes = createServerFn()
  .validator((p: SourcePeriod) => p)
  .handler(async ({ data }): Promise<Result<OrderTypeReport>> => {
    const { from, to } = periodRange(data, await storeToday())
    return load<OrderTypeReport>(`/restaurant/order-types/report?from=${from}&to=${to}`)
  })

export const loadBuyerSources = createServerFn()
  .validator((p: SourcePeriod) => p)
  .handler(async ({ data }): Promise<Result<BuyerSourceReport & { enabled: boolean | null }>> => {
    const [s, sales] = await Promise.all([
      load<{ timezone: string }>('/reports/settings'),
      // g68d: the empty state tells "switched off" from "on, but nobody picked one"; unknown when it cannot be read.
      load<{ buyerSourceEnabled?: boolean }>('/sales/settings'),
    ])
    const enabled = sales.ok && typeof sales.data.buyerSourceEnabled === 'boolean' ? sales.data.buyerSourceEnabled : null
    const tz = s.ok ? s.data.timezone : 'Asia/Jakarta'
    let today: string
    try {
      today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date())
    } catch {
      today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
    }
    const { from, to } = periodRange(data, today)
    const r = await load<BuyerSourceReport>(`/buyer-sources/report?from=${from}&to=${to}`)
    return r.ok ? { ok: true, data: { ...r.data, enabled } } : r
  })

export type PromoPage = {
  today: string
  promos: Promo[]
  /** The promotion the figures belong to, if any (own dates may have none). */
  promo: Promo | null
  /** Null: no promotion yet and no own dates, the empty state. */
  result: PromoResult | null
  /** The promotion is longer than pos-api reads: only its last days are counted. */
  clipped: boolean
  /** The figures could not be read: the page keeps the picker and own dates beside the message (g69-01). */
  error?: string
  /** The window that was asked for, so "Ubah tanggal" opens on it after an error. */
  asked?: { from: string; to: string }
}

/** V3-09 "Hasil promosi": the list to pick from, then the figures of the chosen promotion or own dates. */
export const loadPromoResults = createServerFn()
  .validator((p: PromoSearch) => asPromoSearch(p))
  .handler(async ({ data }): Promise<Result<PromoPage>> => {
    const list = await load<{ today: string; promos: Promo[] }>('/promo-results/promos')
    if (!list.ok) return list
    const { today, promos } = list.data
    const future = futureStartError(data, today)
    if (future && data.from && data.to)
      return { ok: true, data: { today, promos, promo: null, result: null, clipped: false, error: future, asked: { from: data.from, to: data.to } } }
    const w = chosenWindow(promos, data, today)
    if (!w) return { ok: true, data: { today, promos, promo: null, result: null, clipped: false } }
    const q = new URLSearchParams({ from: w.from, to: w.to, shift: data.shift ?? 'previous' })
    const r = await load<PromoResult>(`/promo-results?${q.toString()}`)
    const promo = w.promo ?? null
    const asked = { from: w.from, to: w.to }
    if (!r.ok) return { ok: true, data: { today, promos, promo, result: null, clipped: w.clipped, error: r.error, asked } }
    return { ok: true, data: { today, promos, promo, result: r.data, clipped: w.clipped, asked } }
  })
