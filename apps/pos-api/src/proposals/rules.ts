// G2a "Usulan asisten" (plan 2026-12-15-002): the rules that find a proposal. Pure functions, no I/O; the service
// feeds them rows. Rules, not AI: a proposal costs no credit (design 84).

/** A new price is rounded up to the next Rp500, like a shelf label. */
export const PRICE_STEP = 500;
/** A cost rise counts when the last purchase cost per base unit is above the one before it within this many days. */
export const COST_RISE_WINDOW_DAYS = 60;
/** "Pelanggan lama": at least this many visits, gone this long (and at least three usual gaps), not longer than the cap. */
export const WINBACK_MIN_VISITS = 3;
export const WINBACK_MIN_GONE_DAYS = 21;
export const WINBACK_MAX_GONE_DAYS = 120;
/** One win-back message per customer in this many days. */
export const WINBACK_EVERY_DAYS = 30;
/** A kasbon is proposed for a reminder only past this many days overdue, at most once a week per customer. */
export const KASBON_MIN_OVERDUE_DAYS = 7;
export const KASBON_EVERY_DAYS = 7;
/** "Abaikan 14 hari". */
export const DISMISS_DAYS = 14;
/** Undo of a price change applied now is offered this long. */
export const PRICE_UNDO_MINUTES = 15;

/** Margin as a whole per cent of the selling price, rounded down (never flatters). */
export const marginPercent = (price: number, cost: number) =>
  price <= 0 ? 0 : Math.floor(((price - cost) * 100) / price);

/** The lowest price, rounded up to PRICE_STEP, whose margin on the selling price reaches the target. */
export function proposedPrice(cost: number, targetPercent: number): number {
  const raw = Math.ceil((cost * 100) / (100 - targetPercent));
  return Math.ceil(raw / PRICE_STEP) * PRICE_STEP;
}

/**
 * A price proposal when the cost rose and the margin is now under the target. Null when the cost did not rise, the
 * margin still meets the target, or the proposal would not raise the price.
 */
export function priceProposal(input: {
  price: number;
  cost: number;
  previousCost: number;
  targetPercent: number;
}): { price: number; marginNow: number; marginNew: number } | null {
  const { price, cost, previousCost, targetPercent } = input;
  if (cost <= previousCost || cost <= 0) return null;
  const marginNow = marginPercent(price, cost);
  if (marginNow >= targetPercent) return null;
  const next = proposedPrice(cost, targetPercent);
  if (next <= price) return null;
  return { price: next, marginNow, marginNew: marginPercent(next, cost) };
}

/** The middle gap between visits, in days (the lower middle of an even count). */
export function usualGap(visitDays: number[]): number | null {
  if (visitDays.length < 2) return null;
  const sorted = [...visitDays].sort((a, b) => a - b);
  const gaps = sorted
    .slice(1)
    .map((d, i) => d - sorted[i])
    .sort((a, b) => a - b);
  return gaps[Math.floor((gaps.length - 1) / 2)];
}

/**
 * Whether a customer counts as "Pelanggan lama": enough visits on distinct days, and gone at least
 * max(WINBACK_MIN_GONE_DAYS, 3 usual gaps) but not past WINBACK_MAX_GONE_DAYS. `visitDays` and `today` are day numbers.
 */
export function lapsed(
  visitDays: number[],
  today: number,
): { goneDays: number; usualGap: number } | null {
  const days = [...new Set(visitDays)];
  if (days.length < WINBACK_MIN_VISITS) return null;
  const gap = usualGap(days)!;
  const gone = today - Math.max(...days);
  if (
    gone < Math.max(WINBACK_MIN_GONE_DAYS, 3 * gap) ||
    gone > WINBACK_MAX_GONE_DAYS
  )
    return null;
  return { goneDays: gone, usualGap: gap };
}
