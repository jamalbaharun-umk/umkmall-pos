import { rupiah } from '../../lib/rupiah'

// G2b "Katalog online" (design 88a): the buyer's cart and the WhatsApp message, pure so they are tested on their own.

export type CartLine = { productId: string; name: string; price: number; qty: number }
export type Cart = Record<string, CartLine>

/** Lines and quantity a buyer may ask for, the same limits pos-api checks. */
export const MAX_LINES = 30
export const MAX_QTY = 999

/** Adds (+1) or removes (-1) one of a product; a line at 0 leaves the cart. A new line past MAX_LINES is refused. */
export function step(cart: Cart, p: Omit<CartLine, 'qty'>, by: 1 | -1): Cart {
  const now = cart[p.productId]?.qty ?? 0
  const qty = Math.min(MAX_QTY, Math.max(0, now + by))
  if (!cart[p.productId] && Object.keys(cart).length >= MAX_LINES) return cart
  const next = { ...cart }
  if (qty === 0) delete next[p.productId]
  else next[p.productId] = { ...p, qty }
  return next
}

export const linesOf = (cart: Cart) => Object.values(cart)
export const itemsOf = (cart: Cart) => linesOf(cart).reduce((n, l) => n + l.qty, 0)
export const totalOf = (cart: Cart) => linesOf(cart).reduce((n, l) => n + l.qty * l.price, 0)

/** 6281234567890 -> "0812-3456-7890", for reading on a screen. */
export function phoneText(wa: string): string {
  const local = wa.startsWith('62') ? `0${wa.slice(2)}` : wa
  return local.replace(/^(\d{4})(\d{4})(\d+)$/, '$1-$2-$3')
}

export type Sent = {
  code: string
  storeName: string
  waPhone: string
  lines: { name: string; qty: number; price: number; total: number }[]
  total: number
}

/** The message the buyer sends: the code first, so the store matches it to "Pesanan masuk". */
export function orderMessage(
  sent: Sent,
  buyer: { name: string; delivery: boolean; address: string; note: string },
): string {
  const rows = [
    `Halo ${sent.storeName}, saya pesan lewat katalog Tokolio.`,
    `Kode pesanan: ${sent.code}`,
    `Nama: ${buyer.name}`,
    '',
    ...sent.lines.map((l) => `${l.qty} x ${l.name} ${rupiah(l.total)}`),
    `Perkiraan total: ${rupiah(sent.total)}`,
    '',
    `Cara terima: ${buyer.delivery ? 'Diantar' : 'Ambil di toko'}`,
  ]
  if (buyer.delivery && buyer.address.trim()) rows.push(`Alamat: ${buyer.address.trim()}`)
  if (buyer.note.trim()) rows.push(`Catatan: ${buyer.note.trim()}`)
  rows.push('', 'Mohon dibalas bila pesanan bisa disiapkan.')
  return rows.join('\n')
}

/** The wa.me link that opens a chat to the store with the message typed in. */
export const waLink = (phone: string, text: string) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
