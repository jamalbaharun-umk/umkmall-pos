// The free HPP calculator's arithmetic. Same rules as the app (apps/pos-api/src/recipes/cost.ts and suggest.ts):
// waste is part of what is bought, labour is per batch, fixed costs such as rent are not counted here, and the
// suggested price is cost / (1 - margin), rounded UP to the next Rp100. Inputs are whole rupiah and plain quantities;
// each line is summed as a fraction and the total is rounded up to whole rupiah once, so no rupiah is lost to rounding.

export const PRICE_STEP = 100
export const MIN_MARGIN = 1
export const MAX_MARGIN = 90
export const DEFAULT_MARGIN = 60
/** Waste above this is refused by the app too (the line would cost more than ten times its use). */
export const MAX_WASTE = 90

export interface Ingredient {
  /** What a pack costs, in rupiah. */
  packPrice: number
  /** How much is in that pack, in any unit (1000 for 1 kg in grams). */
  packSize: number
  /** How much one portion uses, in the same unit. */
  used: number
  /** Percent thrown away while cooking (0 to 90). */
  wastePercent: number
}

export interface Recipe {
  ingredients: Ingredient[]
  /** Box, cup, plastic per portion, in rupiah. */
  packagingPerPortion: number
  /** Labour for one batch, in rupiah. */
  laborPerBatch: number
  /** Portions one batch makes. */
  portionsPerBatch: number
}

export interface Breakdown {
  ingredients: number
  packaging: number
  labor: number
  /** Modal 1 porsi: ingredients + packaging + labour, whole rupiah, rounded up. */
  total: number
}

const valid = (n: number, min = 0) => Number.isFinite(n) && n >= min

/** Cost of one ingredient line for one portion, unrounded. Zero for an incomplete line. */
export function lineCost(i: Ingredient): number {
  if (!valid(i.packPrice) || !valid(i.used) || !(i.packSize > 0)) return 0
  const waste = valid(i.wastePercent) ? Math.min(i.wastePercent, MAX_WASTE) : 0
  return (i.packPrice * i.used * 100) / (i.packSize * (100 - waste))
}

export function costPerPortion(r: Recipe): Breakdown {
  const ingredients = r.ingredients.reduce((sum, i) => sum + lineCost(i), 0)
  const packaging = valid(r.packagingPerPortion) ? r.packagingPerPortion : 0
  const labor = valid(r.laborPerBatch) && r.portionsPerBatch >= 1 ? r.laborPerBatch / r.portionsPerBatch : 0
  // A tiny epsilon keeps 1999.9999999 (float noise on an exact 2000) from rounding up to 2001.
  const up = (n: number) => Math.max(0, Math.ceil(n - 1e-9))
  return { ingredients: up(ingredients), packaging: up(packaging), labor: up(labor), total: up(ingredients + packaging + labor) }
}

/** Selling price for `margin` percent over `cost`, rounded up to Rp100; null when there is nothing to price. */
export function suggestedPrice(cost: number, margin: number): number | null {
  if (!Number.isInteger(cost) || cost <= 0) return null
  if (!Number.isInteger(margin) || margin < MIN_MARGIN || margin > MAX_MARGIN) return null
  const d = 100 - margin
  return Math.ceil(cost / d) * PRICE_STEP
}

/** Margin in whole percent that a selling price gives over a cost, rounded down; null without a price. */
export function marginOf(price: number, cost: number): number | null {
  if (!(price > 0)) return null
  return Math.floor(((price - cost) * 100) / price)
}

/** "Rp12.500" with Indonesian grouping. */
export const rupiah = (n: number) => 'Rp' + Math.round(n).toLocaleString('id-ID')
