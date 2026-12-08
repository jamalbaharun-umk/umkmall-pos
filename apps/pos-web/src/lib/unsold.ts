// R10 r10-a8-02 "Tidak laku 30 hari": stock that sold nothing in the last 30 store days. pos-api decides what is
// unsold and its value (batch cost); these only write it in Indonesian.
import { formatDay } from './expiry'
import { rupiah as formatRupiah } from './rupiah'

export type Unsold = {
  days: number
  timezone: string
  total: number
  /** Products with any stock (in the category), so an empty list can say why. */
  stocked: number
  value: number
  truncated: boolean
  rows: {
    productId: string
    sku: string
    name: string
    unit: string
    category: string
    onHand: number
    value: number
    lastSoldAt: string | null
  }[]
}

export const UNSOLD_TITLE = 'Tidak laku 30 hari'

/** The windows a link may ask for ("Kesehatan usaha" links to 180); 30 is the default. */
export const UNSOLD_WINDOWS = [30, 60, 90, 180] as const
export type UnsoldDays = (typeof UNSOLD_WINDOWS)[number]
export const unsoldDaysOf = (v: unknown): UnsoldDays => {
  const n = Number(v)
  return (UNSOLD_WINDOWS as readonly number[]).includes(n) ? (n as UnsoldDays) : 30
}
export const unsoldTitle = (days: UnsoldDays = 30) => `Tidak laku ${days} hari`

/** "Terakhir terjual 2 Okt 2026", or "Belum pernah terjual" for an item no receipt ever carried. */
export function lastSoldText(day: string | null): string {
  return day ? `Terakhir terjual ${formatDay(day)}` : 'Belum pernah terjual'
}

/** One line on a row: units left and when it last sold. */
export function unsoldDetail(r: Pick<Unsold['rows'][number], 'onHand' | 'unit' | 'lastSoldAt'>): string {
  return `Sisa ${r.onHand} ${r.unit.toLowerCase()} · ${lastSoldText(r.lastSoldAt)}`
}

/** The card's and the section's closing line: how many items, and the money held in them. */
export function unsoldFooter(total: number, shown: number, value: number): string {
  const held = `Modal yang tertahan ${formatRupiah(value)}.`
  return total > shown ? `Menampilkan ${shown} dari ${total} barang. ${held}` : `${total} barang. ${held}`
}

/** A row's value; an item without a purchase price says so instead of a misleading Rp0. */
export function unsoldValue(value: number): string {
  return value > 0 ? formatRupiah(value) : 'Harga beli belum diisi'
}

/**
 * The empty list's words (R10 g69-11): no stocked goods at all is not the same as everything selling.
 * `category` is the picked category's name, if any.
 */
export function unsoldEmpty(stocked: number, category?: string, days: UnsoldDays = 30): string {
  if (stocked === 0) return category ? `Tidak ada barang berstok di kategori ${category}.` : 'Belum ada barang yang punya stok.'
  return days === 30
    ? 'Semua barang berstok terjual dalam 30 hari terakhir atau baru ditambahkan bulan ini.'
    : `Semua barang berstok terjual dalam ${days} hari terakhir atau baru ditambahkan.`
}
