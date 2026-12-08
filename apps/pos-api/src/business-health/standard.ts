/**
 * The business health standard ("Kesehatan usaha", owner decision 2026-12-08). One place for every threshold, shared
 * by the page, the dashboard card, the PDF and the agent. Ratios are integer basis points (10000 = 100%), never
 * floats. Where an official rule exists the threshold follows it; the rest are POS rules, marked `basis: 'pos'`, to
 * be reviewed after the 5-store pilot. A status is for the owner and is never a credit score: credit scoring is a
 * licensed activity in Indonesia (POJK 29/2024).
 */

/** Bumped whenever a definition or a threshold changes; printed on the PDF and answered by the API. */
export const DEFINITIONS_VERSION = '2026-12-08.3';

/** `not_applicable` ("Tidak dipakai", design 72 r2): the store does not use it (no kasbon, no stocked items); left out of the whole. */
export type HealthStatus =
  'healthy' | 'attention' | 'fix' | 'not_enough_data' | 'not_applicable';

export type MetricKey =
  | 'bad_kasbon'
  | 'old_stock'
  | 'net_profit'
  | 'margin'
  | 'sales_trend'
  | 'recording_days'
  | 'record_completeness';

/** Where a threshold comes from: an official rule (named in `source`) or the POS's own rule. */
export type Basis = 'official' | 'pos';

export interface Threshold {
  key: MetricKey;
  basis: Basis;
  source: string;
}

export const BPS = 10000;

/** Kasbon "macet": more than this many days past due (OJK kolektibilitas: above 90 days is non-performing). */
export const BAD_KASBON_DAYS = 90;
/** Stock with no sale in this many days is "lama tidak laku" (the age used to provide for obsolete stock, IAS 2). */
export const OLD_STOCK_DAYS = 180;
/** The window of the recording, completeness and stock-speed figures. */
export const RECENT_DAYS = 90;
/** Store days of history before any status is given. */
export const MIN_HISTORY_DAYS = 90;
/** Complete months needed to compare the last 3 with the 3 before (sales trend, margin). */
export const TREND_MONTHS = 6;
/**
 * Design 72 r2: below these a small store is never judged worse than "Perlu perhatian" on kasbon or stock (one late
 * kasbon of Rp50.000 is not a broken business). POS rule.
 */
export const KASBON_MIN_REMAINING = 500_000;
export const KASBON_MIN_COUNT = 3;
export const STOCK_MIN_VALUE = 1_000_000;
export const STOCK_MIN_ITEMS = 10;

export const THRESHOLDS: Record<
  MetricKey,
  Threshold & { attentionBps?: number; fixBps?: number }
> = {
  bad_kasbon: {
    key: 'bad_kasbon',
    basis: 'official',
    source:
      'OJK kolektibilitas (POJK 40/2019): more than 90 days past due is non-performing. 5% = Bank Indonesia limit for non-performing loans. 10% is a POS rule.',
    attentionBps: 500,
    fixBps: 1000,
  },
  old_stock: {
    key: 'old_stock',
    // The 180 days follow IAS 2 practice, but the limits are the POS's own: the screen says "aturan POS".
    basis: 'pos',
    source:
      'Age of 180 days follows the practice of providing for obsolete stock under IAS 2 (stock is never carried above what it can be sold for). The percentages are a POS rule.',
    attentionBps: 500,
    fixBps: 1500,
  },
  net_profit: {
    key: 'net_profit',
    basis: 'official',
    source:
      'Profit and loss as in SAK EMKM; lenders judge ability to repay from operating profit.',
  },
  margin: {
    key: 'margin',
    basis: 'pos',
    source:
      'No national threshold: margins of a warung, a coffee stall and a building store differ widely, so the store is compared with its own 12 months.',
    attentionBps: 300,
    fixBps: 800,
  },
  sales_trend: {
    key: 'sales_trend',
    basis: 'pos',
    source: 'POS rule.',
    attentionBps: 500,
    fixBps: 2000,
  },
  recording_days: {
    key: 'recording_days',
    basis: 'pos',
    source:
      'KUR asks for an active business (at least 6 months). The percentages are a POS rule.',
    attentionBps: 8000,
    fixBps: 5000,
  },
  record_completeness: {
    key: 'record_completeness',
    basis: 'pos',
    source:
      'POS rule: a sale without its cost makes profit look larger than it is.',
    attentionBps: 0,
    fixBps: 500,
  },
};

/** a ÷ b in basis points, rounded half away from zero; null when b is 0. Integers only. */
export function ratioBps(a: number, b: number): number | null {
  if (b === 0) return null;
  const sign = Math.sign(a) * Math.sign(b);
  const q = Math.floor(
    (Math.abs(a) * BPS * 2 + Math.abs(b)) / (Math.abs(b) * 2),
  );
  return sign * q;
}

/** Higher is worse: `share` above `attention` needs attention, above `fix` needs fixing. */
export function statusHigherWorse(
  share: number | null,
  attention: number,
  fix: number,
): HealthStatus {
  if (share == null) return 'not_enough_data';
  if (share > fix) return 'fix';
  if (share >= attention && share > 0) return 'attention';
  return 'healthy';
}

const cap = (s: HealthStatus): HealthStatus => (s === 'fix' ? 'attention' : s);

/**
 * Kasbon macet: share of the remaining kasbon more than 90 days past due. No open kasbon: not used. Under the
 * minimum (Rp500.000 remaining or 3 open kasbon) at most "Perlu perhatian".
 */
export function badKasbonStatus(
  badShareBps: number | null,
  remaining: number,
  openCount: number,
): HealthStatus {
  if (remaining === 0) return 'not_applicable';
  const s = statusHigherWorse(
    badShareBps,
    THRESHOLDS.bad_kasbon.attentionBps!,
    THRESHOLDS.bad_kasbon.fixBps!,
  );
  return remaining < KASBON_MIN_REMAINING || openCount < KASBON_MIN_COUNT
    ? cap(s)
    : s;
}

/**
 * Old stock: share of the stock's value with no sale in 180 days. No stocked item: not used. Under the minimum
 * (Rp1.000.000 of stock or 10 stocked items) at most "Perlu perhatian".
 */
export function oldStockStatus(
  oldShareBps: number | null,
  stockValue: number,
  stockedItems: number,
): HealthStatus {
  if (stockValue === 0) return 'not_applicable';
  const s = statusHigherWorse(
    oldShareBps,
    THRESHOLDS.old_stock.attentionBps!,
    THRESHOLDS.old_stock.fixBps!,
  );
  return stockValue < STOCK_MIN_VALUE || stockedItems < STOCK_MIN_ITEMS
    ? cap(s)
    : s;
}

/** Net profit of the last 3 complete months: all positive healthy, one loss attention, two or three fix. */
export function netProfitStatus(lastThree: number[]): HealthStatus {
  if (lastThree.length < 3) return 'not_enough_data';
  const losses = lastThree.filter((p) => p < 0).length;
  if (losses >= 2) return 'fix';
  if (losses === 1) return 'attention';
  return 'healthy';
}

/** Margin of the last 3 months against the store's own average: a drop in points (bps), or a loss. */
export function marginStatus(
  dropBps: number | null,
  recentMarginBps: number | null,
): HealthStatus {
  if (dropBps == null || recentMarginBps == null) return 'not_enough_data';
  if (recentMarginBps < 0 || dropBps > THRESHOLDS.margin.fixBps!) return 'fix';
  if (dropBps >= THRESHOLDS.margin.attentionBps!) return 'attention';
  return 'healthy';
}

/** Sales of the last 3 months against the 3 before, as a change in bps (negative = down). */
export function salesTrendStatus(changeBps: number | null): HealthStatus {
  if (changeBps == null) return 'not_enough_data';
  const drop = -changeBps;
  if (drop > THRESHOLDS.sales_trend.fixBps!) return 'fix';
  if (drop >= THRESHOLDS.sales_trend.attentionBps!) return 'attention';
  return 'healthy';
}

/** Days with a sale ÷ calendar days: 80% or more healthy, 50% to 79% attention, under 50% fix. */
export function recordingDaysStatus(shareBps: number | null): HealthStatus {
  if (shareBps == null) return 'not_enough_data';
  if (shareBps < THRESHOLDS.recording_days.fixBps!) return 'fix';
  if (shareBps < THRESHOLDS.recording_days.attentionBps!) return 'attention';
  return 'healthy';
}

/**
 * "Harga modal terisi" (design 72 r2): share of sales value on lines WITH a cost. 100% healthy, 95% to 99%
 * attention, below 95% fix.
 */
export function completenessStatus(withCostBps: number | null): HealthStatus {
  if (withCostBps == null) return 'not_enough_data';
  if (withCostBps >= BPS) return 'healthy';
  if (withCostBps >= BPS - THRESHOLDS.record_completeness.fixBps!)
    return 'attention';
  return 'fix';
}

const RANK: Record<HealthStatus, number> = {
  not_applicable: -2,
  not_enough_data: -1,
  healthy: 0,
  attention: 1,
  fix: 2,
};

/** The worst status decides the whole; with no status at all there is not enough data. */
export function overallStatus(statuses: HealthStatus[]): HealthStatus {
  const known = statuses.filter(
    (s) => s !== 'not_enough_data' && s !== 'not_applicable',
  );
  if (known.length === 0) return 'not_enough_data';
  return known.reduce(
    (a, b) => (RANK[b] > RANK[a] ? b : a),
    'healthy' as HealthStatus,
  );
}

/** Indonesian words of a status, everyday language (owner 2026-12-08). */
export const STATUS_LABELS: Record<HealthStatus, string> = {
  healthy: 'Sehat',
  attention: 'Perlu perhatian',
  fix: 'Perlu diperbaiki',
  not_enough_data: 'Belum cukup data',
  not_applicable: 'Tidak dipakai',
};

/** What each metric is called on the screen and in the PDF (everyday words; accounting terms only in PDF notes). */
export const METRIC_LABELS: Record<MetricKey, string> = {
  bad_kasbon: 'Kasbon macet',
  old_stock: 'Stok lama tidak laku',
  net_profit: 'Untung setelah biaya toko',
  margin: 'Untung per Rp100 jualan',
  sales_trend: 'Hasil jualan',
  recording_days: 'Hari mencatat jualan',
  record_completeness: 'Harga modal terisi',
};
