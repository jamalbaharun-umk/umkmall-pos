import { compact, type FieldErrors } from '../../lib/form-checks'
import { rupiah } from '../../lib/rupiah'

// R8 a7 (P0692, P0708): an ingredient's price is typed the way it is bought ("Rp15.000 per 1 kg"), not per gram.
// pos-api keeps the price per package in the ingredient's own unit (`perQty` in grams for a gram ingredient), so the
// package size is converted here, and only whole base units are sent.

export type PackUnit = { value: string; label: string; factor: number }

const MASS = /^(g|gr|gram|grams)$/i
const VOLUME = /^(ml|mili(liter)?)$/i

/** The units a package can be typed in: the ingredient's own unit, plus kg/ons for grams and liter for ml. */
export function packUnitsFor(base: string): PackUnit[] {
  const own = base.trim() || 'satuan'
  const self = { value: 'base', label: own, factor: 1 }
  if (MASS.test(own)) return [{ value: 'kg', label: 'kg', factor: 1000 }, { value: 'ons', label: 'ons', factor: 100 }, self]
  if (VOLUME.test(own)) return [{ value: 'liter', label: 'liter', factor: 1000 }, self]
  return [self]
}

/** The unit a saved package size reads best in: the largest one that divides it, else the ingredient's own. */
export function packUnitOf(perQty: number, units: PackUnit[]): PackUnit {
  return units.find((u) => perQty % u.factor === 0) ?? units[units.length - 1]
}

/** "1", "1,5" or "0.25" in the chosen unit, as whole base units; null when it is not a size or not whole. */
export function packBaseQty(text: string, factor: number): number | null {
  const t = text.trim().replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(t)) return null
  const n = Number(t) * factor
  const whole = Math.round(n)
  return whole >= 1 && Math.abs(n - whole) < 1e-9 ? whole : null
}

const PRICE_MAX = 1_000_000_000_000
const QTY_MAX = 10_000_000
const digits = (s: string) => s.replace(/[.\s]/g, '').replace(/^Rp/i, '')

export function validatePack(cost: string, qty: string, unit: PackUnit, baseUnit: string): FieldErrors {
  const c = digits(cost)
  const base = packBaseQty(qty, unit.factor)
  return compact({
    cost: !c ? 'Harga kemasan wajib diisi' : !/^\d+$/.test(c) ? 'Harga harus bilangan bulat rupiah' : Number(c) > PRICE_MAX ? 'Harga terlalu besar' : undefined,
    perQty: !qty.trim()
      ? 'Isi kemasan wajib diisi'
      : base === null
        ? unit.factor > 1
          ? `Isi kemasan harus lebih dari 0, paling kecil 1 ${baseUnit.trim() || 'satuan'}`
          : 'Isi kemasan harus bilangan bulat lebih dari 0'
        : base > QTY_MAX
          ? 'Isi kemasan terlalu besar'
          : undefined,
  })
}

/** The body pos-api takes: the package price and its size in the ingredient's own unit. */
export function packBody(cost: string, qty: string, unit: PackUnit): { cost: number; perQty: number } {
  return { cost: Number(digits(cost)), perQty: packBaseQty(qty, unit.factor)! }
}

/** "= Rp15 per gram": the check under the fields, or null until both are filled in. Shown, never stored. */
export function perBaseText(cost: string, qty: string, unit: PackUnit, base: string): string | null {
  const c = digits(cost)
  const n = packBaseQty(qty, unit.factor)
  if (!/^\d+$/.test(c) || n === null) return null
  const each = Number(c) / n
  const text = Number.isInteger(each) ? rupiah(each) : `Rp${each.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`
  return `= ${text} per ${base.trim() || 'satuan'}`
}

/** The new ingredient's own fields (R8 a7): a name and the unit the recipe uses; pos-api checks them again. */
export function newIngredientErrors(name: string, unit: string): FieldErrors {
  return compact({
    name: !name.trim() ? 'Nama bahan wajib diisi' : name.trim().length > 120 ? 'Maksimal 120 karakter' : undefined,
    unit: !unit.trim() ? 'Pilih satuan' : undefined,
  })
}

/**
 * PR 209 review: whether a new ingredient got its exact package price. No price asked counts as saved; a price call
 * that failed (refused, or no answer) leaves only the rounded cost per unit, and the row says so.
 */
export function priceSavedOf(priced: null | { ok: boolean; res?: { ok: boolean } }): boolean {
  return priced === null || (priced.ok && priced.res?.ok === true)
}
