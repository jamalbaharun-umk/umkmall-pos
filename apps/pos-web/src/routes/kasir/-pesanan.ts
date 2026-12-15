import { rupiah } from '../../lib/rupiah'

// G2b "Pesanan masuk" (design 88b): orders from the public catalogue waiting at the till. Pure, tested on its own.

export type CatalogOrderLine = { productId: string; name: string; qty: number; price: number; priceNow: number | null }
export type CatalogOrder = {
  id: string
  code: string
  buyerName: string
  delivery: boolean
  note: string
  total: number
  createdAt: string
  /** Whole minutes waited, from 30 minutes on (K8); null before. */
  waitedMinutes: number | null
  lines: CatalogOrderLine[]
}
export type CatalogOrders = { total: number; waPhone: string | null; rows: CatalogOrder[] }

export const REJECT_REASONS = [
  { key: 'out_of_stock', label: 'Barang habis' },
  { key: 'no_chat', label: 'Tidak ada chat WhatsApp dengan kode ini' },
  { key: 'other', label: 'Lainnya' },
] as const
export type RejectReason = (typeof REJECT_REASONS)[number]['key']

/** "Bu Ani, 10.42, Diantar" (+ "menunggu 45 menit" once past 30 minutes). */
export function orderMeta(o: Pick<CatalogOrder, 'buyerName' | 'createdAt' | 'delivery' | 'waitedMinutes'>): string {
  const at = new Date(o.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
  const parts = [o.buyerName, at, o.delivery ? 'Diantar' : 'Ambil di toko']
  if (o.waitedMinutes !== null) parts.push(`menunggu ${waitText(o.waitedMinutes)}`)
  return parts.join(', ')
}

/** 45 -> "45 menit", 130 -> "2 jam 10 menit". */
export function waitText(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h === 0) return `${m} menit`
  return m === 0 ? `${h} jam` : `${h} jam ${m} menit`
}

/** The sentence for a line whose price changed since the order, or null. */
export function priceChange(l: CatalogOrderLine): string | null {
  if (l.priceNow === null) return `${l.name} sudah tidak dijual. Keranjang melewatkan barang ini. Kabari pembeli di WhatsApp.`
  if (l.priceNow === l.price) return null
  const diff = l.priceNow - l.price
  return `Harga ${l.name} ${diff > 0 ? 'naik' : 'turun'} ${rupiah(Math.abs(diff))} sejak dipesan. Keranjang memakai harga sekarang. Kabari pembeli di WhatsApp.`
}

/** A reject needs a note only for "Lainnya". */
export const rejectReady = (reason: RejectReason | null, note: string) =>
  reason !== null && (reason !== 'other' || note.trim().length > 0)
