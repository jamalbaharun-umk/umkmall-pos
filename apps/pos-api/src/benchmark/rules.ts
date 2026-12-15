// G3a "Bandingkan tokoku" (plan 2026-12-15-003): the pure parts. No I/O.

/** Fewer stores than this in a cell and nothing is shown for it: the cell widens to the city, then the province. */
export const BENCHMARK_MIN_STORES = 10;
/** A store compares once it has this many days of recorded sales (3 months). */
export const RECORDED_DAYS = 90;
/** The nightly job recomputes a member's ratios when they are older than this. */
export const SNAPSHOT_MAX_AGE_HOURS = 20;

export const METRICS = [
  'growthPct',
  'marginPct',
  'basket',
  'stockDays',
  'qrisPct',
] as const;
export type Metric = (typeof METRICS)[number];

/** "Kec. Tembalang" and "kecamatan  Tembalang" are one district; "Kab." is "kabupaten". Lower case, one space. */
export function normaliseRegion(
  raw: string,
  kind: 'province' | 'city' | 'district',
): string {
  let t = raw.toLowerCase().replace(/\s+/g, ' ').trim();
  if (kind === 'city') t = t.replace(/^(kabupaten|kab\.?)\s*/, 'kabupaten ');
  if (kind === 'district') t = t.replace(/^(kecamatan|kec\.?)\s*/, '');
  if (kind === 'province') t = t.replace(/^(provinsi|prov\.?)\s*/, '');
  return t.trim();
}

/** The middle value (lower of the two middles for an even count), or null without values. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const v = [...values].sort((a, b) => a - b);
  return v[Math.floor((v.length - 1) / 2)];
}

/** How the store sits among the others: how many are below and above it, and its place 0-100 (ties count half). */
export function position(mine: number, others: readonly number[]) {
  const below = others.filter((x) => x < mine).length;
  const above = others.filter((x) => x > mine).length;
  const equal = others.length - below - above;
  const place =
    others.length === 0
      ? 50
      : Math.round(((below + equal / 2) * 100) / others.length);
  return { below, above, place };
}

/**
 * The position as shown: the place to the nearest 10 and the counts below and above to the nearest tenth of the
 * others, so the figures barely move when one store joins or leaves (hard to read off them).
 */
export function roundedPosition(mine: number, others: readonly number[]) {
  const p = position(mine, others);
  const total = others.length;
  const tenth = (k: number) =>
    total === 0 ? 0 : Math.round((Math.round((k * 10) / total) * total) / 10);
  return {
    below: tenth(p.below),
    above: tenth(p.above),
    place: Math.round(p.place / 10) * 10,
  };
}

/** The first hour of the busiest 2-hour window, from sales counted per hour (24 numbers); null without sales. */
export function peakWindow(perHour: readonly number[]): number | null {
  let best: number | null = null;
  let most = 0;
  for (let h = 0; h <= 22; h += 1) {
    const n = (perHour[h] ?? 0) + (perHour[h + 1] ?? 0);
    if (n > most) {
      most = n;
      best = h;
    }
  }
  return best;
}

/** The commonest value (the lowest on a tie), or null. */
export function mode(values: readonly number[]): number | null {
  const count = new Map<number, number>();
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
  let best: number | null = null;
  let most = 0;
  for (const [v, n] of [...count].sort((a, b) => a[0] - b[0]))
    if (n > most) {
      most = n;
      best = v;
    }
  return best;
}

/**
 * The months a snapshot covers, from the store's today (`YYYY-MM-DD`): the last 3 whole months, and the 3 before for
 * growth. Dates as `YYYY-MM-DD`, inclusive.
 */
export function periods(today: string) {
  const [y, m] = today.split('-').map(Number);
  const first = (k: number) => {
    const d = new Date(Date.UTC(y, m - 1 + k, 1));
    return d.toISOString().slice(0, 10);
  };
  const last = (k: number) => {
    const d = new Date(Date.UTC(y, m - 1 + k + 1, 0));
    return d.toISOString().slice(0, 10);
  };
  return {
    current: { from: first(-3), to: last(-1) },
    previous: { from: first(-6), to: last(-4) },
    monthTo: first(-1),
  };
}
