/**
 * R9 a7-01: weighed and measured goods are bought per kg, ons or liter even when the product has no "Dus"-style unit.
 * A purchase line names the measure; it counts only for a product whose base unit is gram (kg, ons) or ml (liter).
 * The line keeps the same snapshot as a line bought per a product unit (`unitName`, `unitQty`).
 */
export const MEASURES = {
  kg: { qty: 1000, base: /^(g|gr|gram|grams)$/i },
  ons: { qty: 100, base: /^(g|gr|gram|grams)$/i },
  liter: { qty: 1000, base: /^(ml|mili|mililiter|milliliter)$/i },
} as const;

export type Measure = keyof typeof MEASURES;
export const MEASURE_NAMES = Object.keys(MEASURES) as [Measure, ...Measure[]];

/** How many base units one measure holds for a product of this base unit, or null when it does not fit. */
export function measureQty(measure: Measure, baseUnit: string): number | null {
  const m = MEASURES[measure];
  return m.base.test(baseUnit.trim()) ? m.qty : null;
}
