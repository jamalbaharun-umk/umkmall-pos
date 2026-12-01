import type { Kind } from './-api'
import { showCashier } from '../../lib/solo'

// Columns per report, in Lakasir's order. `money` cells render as rupiah; the API sends integer rupiah.
export type Column = { key: string; label: string; money?: boolean; num?: boolean; cashDiff?: boolean }
export type TotalLine = { key: string; label: string; money?: boolean }
/**
 * Design 58: a row as a phone card. `title` and `subtitle` name the row, `facts` are the two or three values a
 * decision needs; every other column sits under "Rincian". Keys missing from the columns (solo mode drops the
 * cashier) are skipped.
 */
export type CardDef = { title: string; subtitle: string[]; facts: string[] }
export type ReportDef = { kind: Kind; title: string; hint: string; columns: Column[]; totals: TotalLine[]; card: CardDef }

const salesTotals: TotalLine[] = [
  { key: 'salesCount', label: 'Jumlah transaksi' },
  { key: 'qty', label: 'Jumlah barang' },
  { key: 'grossSales', label: 'Total sebelum diskon', money: true },
  { key: 'discount', label: 'Diskon', money: true },
  { key: 'voucher', label: 'Voucher', money: true },
  { key: 'tax', label: 'Pajak', money: true },
  { key: 'revenue', label: 'Uang masuk dari jualan', money: true },
  { key: 'cost', label: 'Harga beli barang', money: true },
  { key: 'grossProfit', label: 'Untung dari jualan', money: true },
  { key: 'rounding', label: 'Pembulatan', money: true },
]

/** The product report's rows are net of line discounts: its Total is their sum (`netSales`), its discount the order's. */
const productTotals: TotalLine[] = salesTotals.map((t) =>
  t.key === 'grossSales'
    ? { key: 'netSales', label: 'Total penjualan', money: true }
    : t.key === 'discount'
      ? { key: 'orderDiscount', label: 'Diskon pesanan', money: true }
      : t,
)

export const REPORTS: Record<string, ReportDef> = {
  penjualan: {
    kind: 'sales',
    title: 'Laporan penjualan',
    hint: 'Setiap barang yang terjual, per struk.',
    columns: [
      { key: 'number', label: 'No. struk', num: true },
      { key: 'time', label: 'Waktu' },
      { key: 'cashier', label: 'Kasir' },
      { key: 'sku', label: 'SKU' },
      { key: 'name', label: 'Produk' },
      { key: 'qty', label: 'Qty', num: true },
      { key: 'unitPrice', label: 'Harga', money: true },
      { key: 'lineTotal', label: 'Jumlah', money: true },
      { key: 'cost', label: 'Harga beli barang', money: true },
      { key: 'grossProfit', label: 'Untung dari jualan', money: true },
    ],
    totals: salesTotals,
    card: { title: 'name', subtitle: ['number', 'time', 'cashier'], facts: ['qty', 'lineTotal', 'grossProfit'] },
  },
  produk: {
    kind: 'products',
    title: 'Laporan produk',
    hint: 'Penjualan per produk. Diskon dan voucher per struk serta pajak hanya ada di total.',
    columns: [
      { key: 'sku', label: 'SKU' },
      { key: 'name', label: 'Produk' },
      { key: 'qty', label: 'Terjual', num: true },
      { key: 'sales', label: 'Penjualan', money: true },
      { key: 'cost', label: 'Harga beli barang', money: true },
      { key: 'grossProfit', label: 'Untung dari jualan', money: true },
    ],
    totals: productTotals,
    card: { title: 'name', subtitle: ['sku'], facts: ['qty', 'sales', 'grossProfit'] },
  },
  shift: {
    kind: 'shifts',
    title: 'Laporan kasir',
    hint: 'Per sesi kasir, menurut tanggal kasir dibuka: penjualan dan selisih kas. Penjualan per tanggal ada di laporan penjualan.',
    columns: [
      { key: 'cashier', label: 'Kasir' },
      { key: 'openedAt', label: 'Buka' },
      { key: 'closedAt', label: 'Tutup' },
      { key: 'salesCount', label: 'Transaksi', num: true },
      { key: 'revenue', label: 'Uang masuk dari jualan', money: true },
      { key: 'grossProfit', label: 'Untung dari jualan', money: true },
      { key: 'rounding', label: 'Pembulatan', money: true },
      { key: 'openingCash', label: 'Kas awal', money: true },
      { key: 'receivablePayments', label: 'Pembayaran kasbon', money: true },
      { key: 'cashIn', label: 'Kas masuk', money: true },
      { key: 'cashOut', label: 'Kas keluar', money: true },
      { key: 'expectedCash', label: 'Harusnya ada', money: true },
      { key: 'countedCash', label: 'Uang di laci', money: true },
      { key: 'difference', label: 'Uang kurang/lebih', money: true, cashDiff: true },
    ],
    totals: [
      { key: 'shifts', label: 'Jumlah sesi kasir' },
      { key: 'salesCount', label: 'Jumlah transaksi' },
      { key: 'revenue', label: 'Uang masuk dari jualan', money: true },
      { key: 'cost', label: 'Harga beli barang', money: true },
      { key: 'grossProfit', label: 'Untung dari jualan', money: true },
      { key: 'rounding', label: 'Pembulatan', money: true },
    ],
    // The difference itself is the card's badge (the `cashDiff` column), so it is not a fact.
    card: { title: 'cashier', subtitle: ['openedAt'], facts: ['revenue', 'salesCount'] },
  },
  pembelian: {
    kind: 'purchasing',
    title: 'Laporan pembelian',
    hint: 'Pembelian yang sudah disetujui, menurut tanggal persetujuan.',
    columns: [
      { key: 'date', label: 'Tanggal' },
      { key: 'supplier', label: 'Pemasok' },
      { key: 'sku', label: 'SKU' },
      { key: 'name', label: 'Produk' },
      { key: 'qty', label: 'Qty', num: true },
      { key: 'unitCost', label: 'Harga beli', money: true },
      { key: 'lineTotal', label: 'Jumlah', money: true },
    ],
    totals: [
      { key: 'orders', label: 'Jumlah pembelian' },
      { key: 'qty', label: 'Jumlah barang' },
      { key: 'total', label: 'Total pembelian', money: true },
    ],
    card: { title: 'name', subtitle: ['date', 'supplier'], facts: ['qty', 'unitCost', 'lineTotal'] },
  },
}

export type CardLayout = { title: Column | null; subtitle: Column[]; facts: Column[]; badge: Column | null; more: Column[] }

/**
 * Which columns a phone card shows where. Only columns the report still has count, so solo mode (no cashier) titles a
 * shift by its first subtitle column instead. The `cashDiff` column is the badge; whatever is left goes under Rincian.
 */
export function cardLayout(def: ReportDef): CardLayout {
  const col = (k: string) => def.columns.find((c) => c.key === k)
  const named = [def.card.title, ...def.card.subtitle].map(col).filter((c): c is Column => !!c)
  const [title = null, ...subtitle] = named
  const badge = def.columns.find((c) => c.cashDiff) ?? null
  const facts = def.card.facts.map(col).filter((c): c is Column => !!c && c !== badge)
  const shown = new Set<Column | null>([...named, ...facts, badge])
  return { title, subtitle, facts, badge, more: def.columns.filter((c) => !shown.has(c)) }
}

/** A drawer difference as the shift close screen words it: "Pas", "Kurang Rp500", "Lebih Rp500". */
export function cashDiff(d: number): string {
  const amount = `Rp${Math.abs(d).toLocaleString('id-ID')}`
  return d === 0 ? 'Pas' : d < 0 ? `Kurang ${amount}` : `Lebih ${amount}`
}

/** Whole-number percentage change; null when there is nothing to compare with. */
export function change(current: number, previous: number): number | null {
  return previous === 0 ? null : Math.round(((current - previous) / Math.abs(previous)) * 100)
}

const isCalendarDate = (v: string) => {
  const t = Date.parse(`${v}T00:00:00Z`)
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(v)
}

/** Mirrors pos-api's DateRange schema (same Indonesian messages) so the form answers before the request. */
export function checkRange(from: string, to: string): Record<string, string> {
  const errors: Record<string, string> = {}
  const check = (field: 'from' | 'to', label: string, v: string) => {
    if (!v) errors[field] = `${label} wajib diisi`
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) errors[field] = `${label} harus berformat TTTT-BB-HH`
    else if (!isCalendarDate(v)) errors[field] = `${label} tidak ada di kalender`
  }
  check('from', 'Tanggal mulai', from)
  check('to', 'Tanggal akhir', to)
  if (Object.keys(errors).length === 0) {
    if (from > to) errors.to = 'Tanggal akhir tidak boleh sebelum tanggal mulai'
    else if ((Date.parse(to) - Date.parse(from)) / 86_400_000 >= 366) errors.to = 'Rentang tanggal paling lama 366 hari'
  }
  return errors
}

/** UMK-2130: the P&L warning for products sold without a cost; null when every product sold had one. */
export function costMissingText(products: number): { title: string; body: string } | null {
  if (products <= 0) return null
  return {
    title: `Modal belum diisi untuk ${products} produk`,
    body: 'Untung di atas belum lengkap karena penjualan produk tanpa modal dihitung modalnya Rp0.',
  }
}

/**
 * UMK-2121 solo-owner mode: the on-screen table drops the Kasir column when every row is the owner's (`showCashier`
 * in `lib/solo.ts`). The CSV and PDF keep every column.
 */
export function soloReport(def: ReportDef, solo: boolean, rows: readonly Record<string, unknown>[]): ReportDef {
  if (!def.columns.some((c) => c.key === 'cashier')) return def
  const names = rows.map((r) => String(r.cashier ?? ''))
  return showCashier(solo, names) ? def : { ...def, columns: def.columns.filter((c) => c.key !== 'cashier') }
}

/** One cashier's line in "Laporan kasir"'s summary (design 58): their shifts and the drawer difference of the closed ones. */
/** `difference` nets the shifts; `short` (zero or less) and `over` (zero or more) keep a shortage and a surplus apart. */
export type CashierSummary = {
  id: string
  name: string
  shifts: number
  counted: number
  difference: number
  short: number
  over: number
}

/**
 * Groups the shift rows by who ran them (`cashierId`, else the name for an older pos-api), the largest shortage
 * first: a cashier who came up short leads, even when a surplus on another day nets it out. A shift without a count (still open) adds to `shifts` but not to the difference.
 */
export function cashierSummary(rows: Record<string, string | number | null>[]): CashierSummary[] {
  const by = new Map<string, CashierSummary>()
  for (const r of rows) {
    const name = String(r.cashier ?? 'Staf')
    const id = typeof r.cashierId === 'string' && r.cashierId ? r.cashierId : `name:${name}`
    const s = by.get(id) ?? { id, name, shifts: 0, counted: 0, difference: 0, short: 0, over: 0 }
    s.shifts += 1
    if (typeof r.difference === 'number') {
      s.counted += 1
      s.difference += r.difference
      if (r.difference < 0) s.short += r.difference
      else s.over += r.difference
    }
    by.set(id, s)
  }
  return [...by.values()].sort(
    (a, b) => a.short - b.short || b.over - a.over || a.name.localeCompare(b.name, 'id'),
  )
}

export type QuickRange = 'today' | 'yesterday' | 'week' | 'month'
export const QUICK_RANGES: { key: QuickRange; label: string }[] = [
  { key: 'today', label: 'Hari ini' },
  { key: 'yesterday', label: 'Kemarin' },
  { key: 'week', label: '7 hari' },
  { key: 'month', label: 'Bulan ini' },
]

export const DEFAULT_TIMEZONE = 'Asia/Jakarta'
const DAY_MS = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** The calendar date `YYYY-MM-DD` of an instant in a store's timezone (an unknown zone falls back to WIB). */
function storeDate(now: number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(now))
  } catch {
    return new Intl.DateTimeFormat('en-CA', { timeZone: DEFAULT_TIMEZONE }).format(new Date(now))
  }
}

/**
 * Design 59: the ready-made ranges above a report, as days of the store's timezone (the `timezone` the report answered;
 * WIB when none is known yet). `week` is today and the 6 days before.
 */
export function quickRange(
  key: QuickRange,
  now = Date.now(),
  timeZone = DEFAULT_TIMEZONE,
): { from: string; to: string } {
  const today = storeDate(now, timeZone)
  const back = (days: number) => iso(Date.parse(`${today}T00:00:00Z`) - days * DAY_MS)
  switch (key) {
    case 'today':
      return { from: today, to: today }
    case 'yesterday':
      return { from: back(1), to: back(1) }
    case 'week':
      return { from: back(6), to: today }
    case 'month':
      return { from: `${today.slice(0, 8)}01`, to: today }
  }
}

/** UMK-2161: net profit with nothing recorded as expenses is just the profit from sales; say so instead of leaving it unexplained. */
export const noExpensesNote = (expenses: number): string | undefined =>
  expenses === 0 ? 'Belum ada biaya yang dicatat' : undefined

/**
 * a7-06: a monthly cost (salary, rent, electricity) is booked in full on the day it is paid, so one day's profit after
 * costs can swing far below zero. On a one-day view the page leads with the profit from selling and says why.
 */
export function dailyCostNote(period: string, expenses: number): string | undefined {
  if (period !== 'today' || expenses <= 0) return undefined
  return 'Biaya toko dicatat penuh di hari dibayar. Biaya bulanan seperti gaji, sewa, atau listrik bisa membuat untung satu hari terlihat minus. Pilih Bulan ini untuk gambaran yang pas.'
}
