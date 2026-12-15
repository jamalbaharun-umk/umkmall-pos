// G1a "Daftar belanja" (plan 2026-12-15-001): pure logic for the screen. No React and no I/O: the shape pos-api
// answers, the WhatsApp message, the quantity rules and the draft purchase body.

export type BuyUnit = { id: string | null; name: string; qty: number }
export type RestockRow = {
  productId: string
  name: string
  sku: string
  unit: string
  onHand: number
  threshold: number
  usedWeek: number
  status: 'out' | 'low'
  supplierId: string | null
  buyUnit: BuyUnit | null
  suggestedCount: number
  suggestedBaseQty: number
  lastPrice: number | null
  /** 'cost' = never bought, the product's cost price. */
  priceSource: 'purchase' | 'cost' | null
  estimate: number | null
  cheaper: { supplierId: string; supplierName: string; unitCost: number } | null
}
export type RestockGroup = {
  supplierId: string | null
  name: string | null
  phone: string | null
  /** The newest draft purchase for this supplier from the last 14 days. */
  openDraft: { id: string; number: number | null; createdAt: string } | null
  products: number
  estimate: number
  rows: RestockRow[]
}
export type RestockPage = {
  data: RestockGroup[]
  total: number
  page: number
  perPage: number
  days: number
  summary: { products: number; out: number; estimate: number; unpriced: number; suppliers: number; withoutSupplier: number }
}

/** The days the shelf should last, offered on the screen; pos-api takes 1 to 60. */
export const DAY_OPTIONS = [3, 7, 14] as const
export const DEFAULT_DAYS = 7

/** A typed quantity: a whole number from 0 to 9999 (0 leaves the product out of the order). */
export function parseCount(raw: string): number | null {
  const t = raw.trim()
  if (!/^\d{1,4}$/.test(t)) return null
  return Number(t)
}

/** B6 (persona review): a count far above the suggestion is most likely a typing slip, so the screen asks to check. */
export const tooMany = (count: number, suggested: number) => count > Math.max(suggested * 2, suggested + 5)

/** "dus isi 12" or the base unit in lower case ("pcs"), as the supplier reads it. */
export function unitLabel(row: Pick<RestockRow, 'buyUnit' | 'unit'>): string {
  return row.buyUnit ? `${row.buyUnit.name.toLowerCase()} isi ${row.buyUnit.qty}` : row.unit.toLowerCase()
}

/** The lines that go out: the product, the count the person settled on, and the unit with its pack size (B3). */
export type OrderLine = { row: RestockRow; count: number }

/**
 * The message to the supplier. Names and counts only: no selling price, no cost, no customer data (PRD G1a).
 * The note is the person's own words, added at the end when given.
 */
export function supplierMessage(supplierName: string, lines: OrderLine[], note: string): string {
  const items = lines.filter((l) => l.count > 0).map((l, i) => `${i + 1}. ${l.row.name}: ${l.count} ${unitLabel(l.row)}`)
  const parts = [`Halo ${supplierName}, saya mau pesan:`, ...items]
  const extra = note.trim()
  if (extra) parts.push('', extra)
  parts.push('', 'Mohon kabari total dan jadwal antarnya. Terima kasih.')
  return parts.join('\n')
}

/**
 * The draft purchase for POST /purchasing/orders: per the unit last bought when it still exists, else in base units
 * at the price per base unit (rounded up, like pos-api's own unit cost). A product without a known price goes in at
 * Rp0, to be filled in when the goods arrive.
 */
export function draftBody(supplierId: string, lines: OrderLine[], note: string) {
  return {
    supplierId,
    note: note.trim() || null,
    paymentMethod: null,
    dueDate: null,
    lines: lines
      .filter((l) => l.count > 0)
      .map(({ row, count }) => {
        const price = row.lastPrice ?? 0
        if (row.buyUnit?.id) return { productId: row.productId, unitId: row.buyUnit.id, unitCount: count, unitPrice: price, expiresAt: null }
        if (row.buyUnit) return { productId: row.productId, qty: count * row.buyUnit.qty, unitCost: Math.ceil(price / row.buyUnit.qty), expiresAt: null }
        return { productId: row.productId, qty: count, unitCost: price, expiresAt: null }
      }),
  }
}

/** What a saved draft holds, to tell whether the screen still matches it. */
export const draftKey = (lines: OrderLine[], note: string) =>
  JSON.stringify([lines.filter((l) => l.count > 0).map((l) => [l.row.productId, l.count]), note.trim()])

/**
 * The draft's id after a save, from act()'s answer (`{ ok, res: { ok, id } }`): a create answers the new id, an update
 * keeps the one the screen already holds. Undefined after a failure, so nothing is marked saved.
 */
export const draftIdOf = (r: { ok: boolean; res?: { ok?: boolean; id?: string } }, previous?: string) =>
  r.ok && r.res?.ok ? (r.res.id ?? previous) : undefined

/** "PB-0012", as Pembelian names a purchase. */
export const purchaseLabel = (n: number | null) => (n === null ? 'draf' : `PB-${String(n).padStart(4, '0')}`)

/** The group's money for the counts on screen (B1: always computed from the rows shown). */
export const groupTotal = (lines: OrderLine[]) =>
  lines.reduce((t, l) => t + (l.row.lastPrice ?? 0) * l.count, 0)
