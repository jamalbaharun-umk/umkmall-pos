// G2a "Usulan asisten" (plan 2026-12-15-002, design 84): the shapes of GET /proposals and the words the screen
// builds from them. Pure logic, no React and no I/O. Messages to customers are opened in WhatsApp by the person;
// the POS never sends one.

export type PriceCard = {
  key: string
  productId: string
  name: string
  unit: string
  price: number
  cost: number
  previousCost: number
  proposedPrice: number
  marginNow: number
  marginNew: number
}
export type WinbackCustomer = { memberId: string; name: string; phone: string | null; goneDays: number; usualGap: number }
export type KasbonCustomer = {
  memberId: string
  name: string
  phone: string | null
  amount: number
  overdueDays: number
  lastRemindedAt: string | null
}
export type Proposals = {
  checkedAt: string
  priceTargetPercent: number | null
  price: PriceCard[]
  winback: { customers: WinbackCustomer[] } | null
  kasbon: { customers: KasbonCustomer[]; youngCount: number; total: number } | null
  restock: { products: number; out: number; suppliers: { name: string; products: number }[] } | null
}

export const TABS = ['Semua', 'Harga', 'Pelanggan lama', 'Kasbon', 'Belanja'] as const
export type Tab = (typeof TABS)[number]

/**
 * How many things each tab asks about, as its cards say them: price cards, customers to win back, kasbon customers,
 * products to buy (Mac QA G2a finding 3: "Kasbon (1)" above "4 kasbon lewat jatuh tempo" read as a mismatch).
 */
export function tabCounts(p: Proposals, gone: ReadonlySet<string>): Record<Tab, number> {
  const price = p.price.filter((c) => !gone.has(`price/${c.key}`)).length
  const winback = p.winback && !gone.has('winback/list') ? p.winback.customers.length : 0
  const kasbon = p.kasbon && !gone.has('kasbon/list') ? p.kasbon.customers.length : 0
  const restock = p.restock && !gone.has('restock/list') ? p.restock.products : 0
  return {
    Semua: price + winback + kasbon + restock,
    Harga: price,
    'Pelanggan lama': winback,
    Kasbon: kasbon,
    Belanja: restock,
  }
}

const idr = (n: number) => `Rp${n.toLocaleString('id-ID')}`

/** Profit per unit as a share of the selling price, whole percent rounded down (matches pos-api's rules.ts). */
export const marginOf = (price: number, cost: number) => (price > 0 ? Math.floor(((price - cost) * 100) / price) : 0)

/** "Selamat pagi" before 11, "siang" before 15, "sore" before 18, then "malam": the hour on the person's device. */
export function greeting(hour: number): string {
  if (hour < 11) return 'Selamat pagi'
  if (hour < 15) return 'Selamat siang'
  if (hour < 18) return 'Selamat sore'
  return 'Selamat malam'
}

/** The default win-back words, without the greeting: the person may edit them. */
export const winbackBody = (store: string) =>
  `sudah lama tidak mampir ke ${store}. Kami tunggu kedatangannya lagi. Terima kasih.`

/** The voucher sentence, put before the closing "Terima kasih." only when the person ticked the discount. */
export const voucherSentence = (code: string, amount: number, until: string) =>
  `Ada potongan ${idr(amount)} dengan kode ${code} sampai ${until}.`

/** One customer's win-back message: greeting and name, the (edited) body, the voucher sentence when there is one. */
export function winbackMessage(hour: number, name: string, body: string, voucher: string | null): string {
  const text = body.trim()
  const withVoucher = voucher
    ? /Terima kasih\.?$/.test(text)
      ? text.replace(/\s*Terima kasih\.?$/, ` ${voucher} Terima kasih.`)
      : `${text} ${voucher}`
    : text
  return `${greeting(hour)} ${name}, ${withVoucher}`
}

/** The kasbon reminder: friendly, the amount, how to pay. Never a threat, never a late fee. */
export const kasbonMessage = (hour: number, name: string, store: string, amount: number) =>
  `${greeting(hour)} ${name}, mengingatkan kasbon di ${store} ${idr(amount)}. Kalau sudah ada rezeki, bisa dibayar di toko atau dicicil. Terima kasih.`

/** Win-back voucher: Rp5.000 off, valid 14 days, code MAMPIR + day and month (MAMPIR1512). */
export const WINBACK_VOUCHER_AMOUNT = 5000
export const WINBACK_VOUCHER_DAYS = 14
export function winbackVoucher(today: Date, kuota: number) {
  const pad = (n: number) => String(n).padStart(2, '0')
  const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + WINBACK_VOUCHER_DAYS - 1)
  return {
    code: `MAMPIR${pad(today.getDate())}${pad(today.getMonth() + 1)}`,
    body: {
      name: 'Potongan pelanggan lama',
      code: `MAMPIR${pad(today.getDate())}${pad(today.getMonth() + 1)}`,
      type: 'flat' as const,
      nominal: WINBACK_VOUCHER_AMOUNT,
      kuota,
      startDate: ymd(today),
      expired: ymd(end),
      minimalBuying: 0,
    },
    until: end.toLocaleDateString('id-ID', { day: 'numeric', month: 'long' }),
  }
}

/** "lewat 12 hari" / "terakhir belanja 24 hari lalu" helpers. */
export const goneText = (c: WinbackCustomer) => `terakhir belanja ${c.goneDays} hari lalu, biasanya tiap ${c.usualGap} hari`

export function remindedText(iso: string | null): string {
  if (!iso) return 'Belum pernah diingatkan.'
  return `Terakhir diingatkan ${new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}.`
}

/** The few words for when a price change starts. */
export const whenText = (when: 'now' | 'tomorrow') => (when === 'now' ? 'mulai sekarang' : 'mulai besok pukul 05.00')

/** One page of a list held on screen (the win-back and kasbon people), 1-based. */
export function slicePage<T>(rows: readonly T[], page: number, perPage: number): T[] {
  const last = Math.max(1, Math.ceil(rows.length / perPage))
  const p = Math.min(Math.max(1, page), last)
  return rows.slice((p - 1) * perPage, p * perPage)
}
