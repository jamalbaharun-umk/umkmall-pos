import { check, compact, type FieldErrors } from '../../lib/form-checks'
import { moneyTextError, readMoney } from '../../lib/money-input'

/** `expiresAt` is `YYYY-MM-DD` or empty (UMK-2087: the batch does not expire). */
/** `qty` and `unitCost` are per the chosen unit: per `unitId` when set (feature 61), else per base unit. */
export type OrderLine = { productId: string; qty: string; unitCost: string; expiresAt?: string; unitId?: string }
export type OpnameLine = { productId: string; countedQty: string; reason: string }
/** An empty date is fine; a filled one must be a real calendar day. Whether it is before today is the server's call. */
export function checkExpiry(v: string | undefined): string | undefined {
  if (!v) return undefined
  const t = Date.parse(`${v}T00:00:00Z`)
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(t) && new Date(t).toISOString().startsWith(v)
    ? undefined
    : 'Tanggal kedaluwarsa tidak valid'
}
export const toInt = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN)
/** A rupiah field ("20rb", "1,5jt", "20.000") as a number; NaN when empty or it does not read (UMK-2149). */
export const toMoney = (s: string) => {
  const r = readMoney(s)
  return s.trim() && r.ok ? r.value : NaN
}

/** Design 61's ways to pay a supplier; anything else is "Lainnya" with the words typed (pos-api keeps free text). */
export const PURCHASE_METHODS = ['Tunai', 'Transfer', 'QRIS toko', 'EDC'] as const
export const OTHER_METHOD = 'Lainnya'
export type MethodPick = { choice: string; other: string }

/** A saved method back into the pick-list: a known word picks itself, any other text is "Lainnya" with that text. */
export function methodPick(saved: string | null | undefined): MethodPick {
  const v = (saved ?? '').trim()
  if (!v) return { choice: '', other: '' }
  const known = PURCHASE_METHODS.find((m) => m.toLowerCase() === v.toLowerCase())
  return known ? { choice: known, other: '' } : { choice: OTHER_METHOD, other: v }
}

/** What is sent: the picked word, the typed words for "Lainnya", or null when nothing is picked. */
export const methodValue = (m: MethodPick): string | null =>
  m.choice === OTHER_METHOD ? m.other.trim() || null : m.choice || null

// Mirrors pos-api's OrderCreate: supplier required, qty 1–100.000, unit cost Rp0–1.000.000.000, one line per
// product, total ≤ Rp1 triliun. Field keys match the server's (`lines.0.qty`) so both land on the same field.
export function validateOrder(v: { supplierId: string; lines: OrderLine[]; method?: MethodPick }): FieldErrors {
  const seen = new Set<string>()
  const e: Record<string, string | undefined> = {
    supplierId: v.supplierId ? undefined : 'Pilih pemasok',
    paymentMethod: v.method?.choice === OTHER_METHOD && !v.method.other.trim() ? 'Tulis cara bayarnya' : undefined,
  }
  v.lines.forEach((l, i) => {
    e[`lines.${i}.productId`] = !l.productId
      ? 'Pilih produk'
      : seen.has(l.productId)
        ? 'Satu produk cukup satu baris'
        : undefined
    seen.add(l.productId)
    e[`lines.${i}.qty`] = check.wholeNumber(l.qty, { min: 1, max: 100_000 })
    e[`lines.${i}.unitCost`] =
      moneyTextError(l.unitCost) ?? check.wholeNumber(String(toMoney(l.unitCost)).replace('NaN', l.unitCost), { max: 1_000_000_000, label: 'Harga beli' })
    e[`lines.${i}.expiresAt`] = checkExpiry(l.expiresAt)
  })
  const total = v.lines.reduce((n, l) => n + (toInt(l.qty) * toMoney(l.unitCost) || 0), 0)
  if (total > 1_000_000_000_000) e.lines = 'Total pembelian maksimal Rp1.000.000.000.000'
  return compact(e)
}

// Mirrors pos-api's OpnameCreate: product required once, counted 0–1.000.000, reason ≤ 200.
export function validateOpname(lines: OpnameLine[]): FieldErrors {
  const seen = new Set<string>()
  const e: Record<string, string | undefined> = {}
  lines.forEach((l, i) => {
    e[`lines.${i}.productId`] = !l.productId
      ? 'Pilih produk'
      : seen.has(l.productId)
        ? 'Satu produk cukup satu baris'
        : undefined
    seen.add(l.productId)
    e[`lines.${i}.countedQty`] = check.wholeNumber(l.countedQty, { max: 1_000_000, label: 'Jumlah dihitung' })
    e[`lines.${i}.reason`] = l.reason.trim().length > 200 ? 'Maksimal 200 karakter' : undefined
  })
  return compact(e)
}
