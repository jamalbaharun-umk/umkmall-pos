// R10 r10-a8-02 "Tidak laku 30 hari": stock that sold nothing in the last 30 store days. pos-api decides what is
// unsold and its value (batch cost); these only write it in Indonesian.
import { formatDay } from './expiry'
import { rupiah as formatRupiah } from './rupiah'

export type Unsold = {
  days: number
  timezone: string
  /** Goods with stock at all (in the category, if one is chosen). */
  stocked: number
  total: number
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
