// The quick health check on the site: five of the app's seven measures, from figures a visitor can answer from
// memory. Limits are the app's (apps/pos-api/src/business-health/standard.ts, DEFINITIONS_VERSION 2026-12-08.3);
// keep them in step. Margin and "Harga modal terisi" need the app's records and are left out. Never a credit score.

export type Status = 'healthy' | 'attention' | 'fix' | 'not_applicable'

export const STATUS_LABELS: Record<Status, string> = {
  healthy: 'Sehat',
  attention: 'Perlu perhatian',
  fix: 'Perlu diperbaiki',
  not_applicable: 'Tidak dipakai',
}

const BPS = 10_000
export const KASBON_MIN_REMAINING = 500_000
export const STOCK_MIN_VALUE = 1_000_000

/** a ÷ b in basis points, rounded half up for non-negative inputs; null when b is not positive. */
export function shareBps(a: number, b: number): number | null {
  if (!(b > 0) || !(a >= 0)) return null
  return Math.floor((a * BPS * 2 + b) / (b * 2))
}

function higherWorse(share: number | null, attention: number, fix: number): Status {
  if (share == null) return 'not_applicable'
  if (share > fix) return 'fix'
  if (share >= attention && share > 0) return 'attention'
  return 'healthy'
}
const cap = (s: Status): Status => (s === 'fix' ? 'attention' : s)

export type Trend = 'up' | 'down_small' | 'down_big'
/** Sales of the last 3 months against the 3 before: down more than 20% fix, 5% to 20% attention. */
export const salesTrend = (t: Trend): Status => (t === 'down_big' ? 'fix' : t === 'down_small' ? 'attention' : 'healthy')

/** Months with a loss among the last 3: none healthy, one attention, two or three fix. */
export const netProfit = (lossMonths: number): Status => (lossMonths >= 2 ? 'fix' : lossMonths === 1 ? 'attention' : 'healthy')

/** Kasbon more than 90 days late as a share of what is still owed: 5% attention, over 10% fix; small books capped. */
export function badKasbon(remaining: number, late90: number): Status {
  if (!(remaining > 0)) return 'not_applicable'
  const s = higherWorse(shareBps(Math.min(late90, remaining), remaining), 500, 1_000)
  return remaining < KASBON_MIN_REMAINING ? cap(s) : s
}

/** Stock value with no sale in 180 days as a share of all stock: 5% attention, over 15% fix; small stock capped. */
export function oldStock(stockValue: number, unsold180: number): Status {
  if (!(stockValue > 0)) return 'not_applicable'
  const s = higherWorse(shareBps(Math.min(unsold180, stockValue), stockValue), 500, 1_500)
  return stockValue < STOCK_MIN_VALUE ? cap(s) : s
}

/** Days with a recorded sale out of the last 30: 80% or more healthy, 50% to 79% attention, under 50% fix. */
export function recordingDays(days: number): Status {
  const share = shareBps(Math.min(Math.max(days, 0), 30), 30) ?? 0
  return share < 5_000 ? 'fix' : share < 8_000 ? 'attention' : 'healthy'
}

const RANK: Record<Status, number> = { not_applicable: -1, healthy: 0, attention: 1, fix: 2 }
/** The worst status decides the whole. */
export const overall = (all: Status[]): Status =>
  all.reduce<Status>((a, b) => (RANK[b] > RANK[a] ? b : a), 'healthy')
