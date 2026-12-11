// UMK-1985: pure logic of the product form's "Satuan lain" and "Harga grosir" editors. The rules mirror
// pos-api's catalog/pricing.ts so an obviously wrong list never reaches the server; the server stays the authority.
import { check, compact, type FieldErrors } from '../../../lib/form-checks'
import { moneyBad, moneyPlain, plainNumber } from '../../../lib/validate'
import { rupiah } from '../../../lib/rupiah'

/** What the form holds: raw text, so "1,5" gets a message instead of silently becoming 15. */
export type UnitRow = { name: string; unitQty: string; price: string }
export type TierRow = { minQty: string; price: string }
export type UnitInput = { name: string; unitQty: number; price: number }
export type TierInput = { minQty: number; price: number }
export type SaveWarning = { code: string; field: string; message: string }

export const MAX_UNITS = 10
export const MAX_TIERS = 10

export const blankUnit = (): UnitRow => ({ name: '', unitQty: '', price: '' })
export const blankTier = (): TierRow => ({ minQty: '', price: '' })

export const unitRowsOf = (units: readonly UnitInput[] | undefined): UnitRow[] =>
  (units ?? []).map((u) => ({ name: u.name, unitQty: String(u.unitQty), price: String(u.price) }))
export const tierRowsOf = (tiers: readonly TierInput[] | undefined): TierRow[] =>
  (tiers ?? []).map((t) => ({ minQty: String(t.minQty), price: String(t.price) }))

const num = (text: string) => Number(plainNumber(text))
const moneyNum = (text: string) => Number(moneyPlain(text))

/** Rupiah with Indonesian thousand dots, independent of the runtime's locale data. */
export const formatRp = (n: number) => rupiah(Math.round(n))

/**
 * Errors keyed like pos-api's: `units.<i>.name|unitQty|price`. `baseUnit` is the base unit's name (a unit may not
 * repeat it); names are unique ignoring case.
 */
export function unitErrors(rows: readonly UnitRow[], baseUnit: string): FieldErrors {
  const e: Record<string, string | undefined> = {}
  const seen = new Set([baseUnit.trim().toLowerCase()])
  rows.forEach((r, i) => {
    const name = r.name.trim()
    const key = name.toLowerCase()
    e[`units.${i}.name`] = !name
      ? 'Nama satuan wajib diisi'
      : name.length > 20
        ? 'Maksimal 20 karakter'
        : seen.has(key)
          ? 'Nama satuan tidak boleh sama dengan satuan lain'
          : undefined
    seen.add(key)
    e[`units.${i}.unitQty`] = check.wholeNumber(plainNumber(r.unitQty), { min: 2, max: 10_000, label: 'Isi per satuan' })
    e[`units.${i}.price`] = moneyBad(r.price, { min: 1, label: 'Harga satuan' })
  })
  return compact(e)
}

/**
 * Errors keyed `priceTiers.<i>.minQty|price`. Rows are checked in the order shown: the quantity must rise and the
 * price must fall from one row to the next, and no tier may cost more than the base price (`sellingPrice`, text).
 */
export function tierErrors(rows: readonly TierRow[], sellingPrice: string): FieldErrors {
  const e: Record<string, string | undefined> = {}
  const base = moneyNum(sellingPrice)
  const baseOk = Number.isFinite(base) && base > 0
  let prevQty: number | undefined
  let prevPrice: number | undefined
  rows.forEach((r, i) => {
    const qtyBad = check.wholeNumber(plainNumber(r.minQty), { min: 2, max: 1_000_000, label: 'Jumlah minimal' })
    const priceBad = moneyBad(r.price, { min: 1, label: 'Harga grosir' })
    const qty = num(r.minQty)
    const price = moneyNum(r.price)
    e[`priceTiers.${i}.minQty`] =
      qtyBad ?? (prevQty !== undefined && qty <= prevQty ? 'Jumlah minimal harus lebih besar dari baris di atasnya' : undefined)
    e[`priceTiers.${i}.price`] =
      priceBad ??
      (baseOk && price > base
        ? 'Harga grosir tidak boleh melebihi harga jual'
        : prevPrice !== undefined && price >= prevPrice
          ? 'Harga grosir harus lebih murah dari baris di atasnya'
          : undefined)
    if (!qtyBad) prevQty = qty
    if (!priceBad) prevPrice = price
  })
  return compact(e)
}

export const unitsToInput = (rows: readonly UnitRow[]): UnitInput[] =>
  rows.map((r) => ({ name: r.name.trim(), unitQty: num(r.unitQty), price: moneyNum(r.price) }))
export const tiersToInput = (rows: readonly TierRow[]): TierInput[] =>
  rows.map((r) => ({ minQty: num(r.minQty), price: moneyNum(r.price) }))

/**
 * The hint under a unit's price: what one base unit costs in the pack and what the pack saves against buying loose
 * at the base price ("Setara Rp3.250 per pcs. Beli 1 Dus hemat Rp6.000."). Null until both numbers are valid.
 */
export function unitHint(row: UnitRow, baseUnit: string, sellingPrice: string): string | null {
  const qty = num(row.unitQty)
  const price = moneyNum(row.price)
  const base = moneyNum(sellingPrice)
  if (!Number.isInteger(qty) || qty < 2 || !Number.isInteger(price) || price < 1) return null
  const each = price / qty
  const per = Number.isInteger(each) ? formatRp(each) : `sekitar ${formatRp(each)}`
  const name = row.name.trim() || 'satuan'
  const saved = Number.isInteger(base) && base > 0 ? qty * base - price : 0
  return `Setara ${per} per ${baseUnit.trim() || 'satuan dasar'}.${saved > 0 ? ` Beli 1 ${name} hemat ${formatRp(saved)}.` : ''}`
}

/** Drops the errors of one list ("units", "priceTiers") or of one row of it, after an edit. */
export function clearRowErrors(errors: FieldErrors, list: string, row?: number): FieldErrors {
  const prefix = row === undefined ? `${list}.` : `${list}.${row}.`
  const next = Object.fromEntries(Object.entries(errors).filter(([k]) => k !== list && !k.startsWith(prefix)))
  return Object.keys(next).length === Object.keys(errors).length ? errors : next
}

/**
 * Profit per item for a screen: selling price minus cost, or the plain words "Belum diketahui" while no cost was
 * filled (cost 0 means "not filled": showing the selling price as profit made owners think they earn all of it).
 */
export function profitText(sellingPrice: number, costPrice: number | undefined, money: (n: number) => string): string {
  return !costPrice ? 'Belum diketahui' : money(sellingPrice - costPrice)
}

/**
 * F1-02: a new goods product saved with Stok awal left empty is sold without counting stock ("Tanpa stok"), like the
 * CSV import's empty stock column. Tracked at 0 it would show "Habis" and the first sale would be refused. Typing a
 * number, even 0, keeps it counted; an ingredient (never sold) stays counted.
 */
export function typeOnCreate<T extends string>(type: T, stockText: string): T | 'non_stock' {
  return type === 'product' && stockText.trim() === '' ? 'non_stock' : type
}

/** a6-12: a selling price under the cost is allowed (obral) but said: "Rugi Rp800 per PCS". Null when there is no loss. */
export function belowCostText(costPrice: number, sellingPrice: number, unit: string): string | null {
  if (!(sellingPrice > 0) || !(costPrice > sellingPrice)) return null
  return `Harga jual di bawah modal: rugi ${rupiah(costPrice - sellingPrice)} per ${unit.trim() || 'satuan'}. Tetap bisa disimpan, misalnya untuk harga obral.`
}

/** a6-20, a7-16: the cost of one base unit from a pack bought whole ("Harga dus / isi"), rounded to whole rupiah. */
export function costPerUnit(packPrice: number, packQty: number): number | null {
  if (!(packPrice > 0) || !Number.isInteger(packQty) || packQty <= 0) return null
  return Math.round(packPrice / packQty)
}

/** a6-20: one line per product type, so "Jenis" explains itself. */
export const TYPE_HELP: Record<string, string> = {
  product: 'Dijual di kasir dan dihitung stoknya.',
  ingredient: 'Dipakai di resep, dihitung stoknya, tidak tampil di kasir.',
  service: 'Jasa, misalnya potong rambut. Tanpa stok.',
  non_stock: 'Dijual di kasir tanpa menghitung stok.',
  bundle: 'Beberapa menu dengan satu harga. Isi tetap dan pilihannya diatur di halaman produk setelah disimpan.',
}

/**
 * a7-16: an ingredient is never sold at the till, so its form has no "Harga jual" and no wholesale tiers. pos-api still
 * wants a price above 0: the hidden price is the cost (at least Rp1), which raises no "below cost" warning.
 */
export const hasSellingPrice = (type: string): boolean => type !== 'ingredient'
export const hiddenSellingPrice = (costPrice: number): number => Math.max(Math.round(costPrice), 1)

/**
 * The toast after a new product is saved (R10 g70-09). It says the product can be sold right away only when it is
 * active and sells without stock; an inactive one says it is off, so nobody looks for it at the till.
 */
export function createdToast(name: string, o: { active: boolean; sellsWithoutStock: boolean }): string {
  if (!o.active) return `Produk ${name} dibuat, belum aktif. Nyalakan Aktif agar muncul di Kasir.`
  return o.sellsWithoutStock ? `Produk ${name} dibuat, bisa langsung dijual` : `Produk ${name} dibuat`
}
