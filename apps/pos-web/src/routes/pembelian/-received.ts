import { type OrderLine, toInt, toMoney } from './-validate'

/** A unit a product is also sold in ("Dus" of 40 pcs), as the purchase line's "Dibeli per" choice. */
export type BuyUnit = { id: string; name: string; unitQty: number }
/** A product's base unit name ("pcs") and its other units. */
export type ProductUnits = { unit: string; units: BuyUnit[] }

/**
 * R9 a7-01: goods counted in gram are also bought per kg or ons, and goods counted in ml per liter, without a unit of
 * their own. pos-api takes these as `measure` (purchasing/measures.ts, same names and sizes); here they are buy units
 * whose id starts with `measure:`, so a saved line bought per kg finds its unit again by name like a "Dus" does.
 */
const MEASURES = [
  { name: 'kg', unitQty: 1000, base: /^(g|gr|gram|grams)$/i },
  { name: 'ons', unitQty: 100, base: /^(g|gr|gram|grams)$/i },
  { name: 'liter', unitQty: 1000, base: /^(ml|mili|mililiter|milliliter)$/i },
] as const
const MEASURE_ID = 'measure:'

/** The product's units plus the measures its base unit allows (kg and ons for gram, liter for ml), measures first. */
export function withMeasures(u: ProductUnits): ProductUnits {
  const measures = MEASURES.filter((m) => m.base.test(u.unit.trim())).map((m) => ({ id: MEASURE_ID + m.name, name: m.name, unitQty: m.unitQty }))
  return { ...u, units: [...measures, ...u.units.filter((x) => !x.id.startsWith(MEASURE_ID))] }
}

/** The unit a new line starts in: kg or liter for weighed and measured goods (as they are bought), else none. */
export const defaultBuyUnit = (u: ProductUnits | undefined): BuyUnit | undefined => u?.units.find((x) => x.id.startsWith(MEASURE_ID))

/**
 * What one line comes to in base units (feature 61): the count in the chosen unit times its size, and the cost per
 * base unit, rounded UP as pos-api stores it. `rounded` says the label "dibulatkan" is due. Null until the line reads.
 */
export function perBase(line: OrderLine, unit: BuyUnit | undefined) {
  const count = toInt(line.qty)
  const price = toMoney(line.unitCost)
  if (!unit || !(count > 0) || !(price >= 0)) return null
  return {
    qty: count * unit.unitQty,
    costEach: Math.ceil(price / unit.unitQty),
    rounded: price % unit.unitQty !== 0,
  }
}

/** The line as pos-api takes it: per unit when a unit is chosen, else in base units. */
export function lineBody(l: OrderLine) {
  const common = { productId: l.productId, expiresAt: l.expiresAt || null }
  if (l.unitId?.startsWith(MEASURE_ID))
    return { ...common, measure: l.unitId.slice(MEASURE_ID.length), unitCount: toInt(l.qty), unitPrice: toMoney(l.unitCost) }
  return l.unitId
    ? { ...common, unitId: l.unitId, unitCount: toInt(l.qty), unitPrice: toMoney(l.unitCost) }
    : { ...common, qty: toInt(l.qty), unitCost: toMoney(l.unitCost) }
}

/** Preview only, as the invoice reads: count × price per chosen unit. pos-api computes the stored total. */
export const orderTotal = (lines: OrderLine[]) =>
  lines.reduce((sum, l) => sum + (toInt(l.qty) * toMoney(l.unitCost) || 0), 0)

export type PayChoice = { lunas: boolean; source: 'drawer' | 'outside' }
/** The drawer as the payment step sees it: whether this person may pay from it, and whether it is open now. */
export type Drawer = { canUse: boolean; open: boolean; autoOpen: boolean }

/** The design's default: Lunas, from the till's drawer when the person may use it, else outside it. */
export const defaultPay = (d: Drawer): PayChoice => ({ lunas: true, source: d.canUse ? 'drawer' : 'outside' })

/**
 * Whether the payment step must offer "Buka shift" first: paying from the drawer needs an open shift, unless pos-api
 * opens the owner's shift itself (solo-owner mode, feature 40).
 */
export const needsShift = (p: PayChoice, d: Drawer) => p.lunas && p.source === 'drawer' && !d.open && !d.autoOpen

/** "Belum dibayar": nothing when Lunas, the whole total when paid later. */
export const unpaidOf = (p: PayChoice, total: number) => (p.lunas ? 0 : total)

type SavedLine = { qty: number; unitCost?: number; unitName?: string | null; unitCount?: number | null; unitPrice?: number | null }

/** "2 Dus (80)" for a line bought per a unit, else the base quantity. */
export const qtyText = (l: SavedLine) => (l.unitName && l.unitCount ? `${l.unitCount} ${l.unitName} (${l.qty})` : String(l.qty))

/** "Rp110.000 per dus · Rp2.750 per pcs (dibulatkan)" for a line bought per a unit, else the cost per unit. */
export function costText(l: SavedLine, fmt: (n: number) => string) {
  const each = fmt(l.unitCost ?? 0)
  if (!l.unitName || l.unitPrice == null || !l.unitCount) return each
  const rounded = l.unitPrice * l.unitCount !== (l.unitCost ?? 0) * l.qty
  return `${fmt(l.unitPrice)} per ${l.unitName.toLowerCase()} · ${each} per satuan${rounded ? ' (dibulatkan)' : ''}`
}
