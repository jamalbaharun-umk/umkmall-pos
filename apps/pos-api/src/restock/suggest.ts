// G1a "Daftar belanja" (plan 2026-12-15-001): how much of a product to buy so the shelf lasts the chosen days.
// Pure arithmetic over base units, shared by the service and its unit test.

/** Days of sales the average is taken over. */
export const USAGE_WINDOW_DAYS = 28;

export type SuggestInput = {
  /** Base units on hand now. */
  onHand: number;
  /** The product's own "stok menipis" threshold, in base units. */
  threshold: number;
  /** Base units that left the shelf by sale or recipe use in the last USAGE_WINDOW_DAYS days (net of voids). */
  used: number;
  /** How many days the shelf should last after this purchase. */
  days: number;
  /** Base units in the unit the store last bought it in (a dus of 12 = 12), or null when bought per base unit. */
  unitQty: number | null;
};

export type Suggestion = {
  /** Base units to buy, already rounded up to whole buying units. */
  baseQty: number;
  /** Buying units (dus) to order, or base units when bought per base unit. */
  unitCount: number;
  /** Base units the store is expected to use over `days`. */
  need: number;
};

/**
 * A product is on the list when it is at or under its threshold, or when what is on hand will not last `days`.
 * The target is the expected use over `days` plus the threshold as a safety margin; what is on hand counts
 * against it. Returns null when nothing needs buying.
 */
export function suggest(i: SuggestInput): Suggestion | null {
  const onHand = Math.max(i.onHand, 0);
  const used = Math.max(i.used, 0);
  const need = Math.ceil((used * i.days) / USAGE_WINDOW_DAYS);
  const low = onHand <= i.threshold;
  const runsOut = onHand < need;
  if (!low && !runsOut) return null;
  const missing = Math.max(need + i.threshold - onHand, 1);
  const per = i.unitQty && i.unitQty >= 2 ? i.unitQty : 1;
  const unitCount = Math.ceil(missing / per);
  return { baseQty: unitCount * per, unitCount, need };
}
