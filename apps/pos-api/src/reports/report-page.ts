import { z } from 'zod';

/**
 * Report tables page on the server (design 71 rule 5). The figures above the table (totals, the cashier filter,
 * the per-cashier panel, whether a cashier column is shown) are computed from every row of the range; only the rows
 * of one page go to the screen. PDF and CSV keep reading the whole report.
 */
export const ReportPageQuery = z.object({
  page: z.coerce.number().int().min(1).optional(),
  perPage: z.coerce.number().int().min(1).max(100).default(20),
  /** "Laporan kasir": the rows of one cashier, by the id of their line in `cashierSummary`. */
  shiftCashier: z.string().trim().min(1).max(80).optional(),
});
export type ReportPageQuery = z.infer<typeof ReportPageQuery>;

type Row = Record<string, unknown>;

/** One cashier's line in "Laporan kasir" (design 58): their shifts and the drawer difference of the counted ones. */
export type CashierSummary = {
  id: string;
  name: string;
  shifts: number;
  counted: number;
  difference: number;
  short: number;
  over: number;
};

/** Groups shift rows by who ran them, the largest shortage first (moved from pos-web, same order). */
export function cashierSummary(rows: Row[]): CashierSummary[] {
  const by = new Map<string, CashierSummary>();
  for (const r of rows) {
    const name =
      typeof r.cashier === 'string' && r.cashier ? r.cashier : 'Staf';
    const id = summaryId(r);
    const s = by.get(id) ?? {
      id,
      name,
      shifts: 0,
      counted: 0,
      difference: 0,
      short: 0,
      over: 0,
    };
    s.shifts += 1;
    if (typeof r.difference === 'number') {
      s.counted += 1;
      s.difference += r.difference;
      if (r.difference < 0) s.short += r.difference;
      else s.over += r.difference;
    }
    by.set(id, s);
  }
  return [...by.values()].sort(
    (a, b) =>
      a.short - b.short ||
      b.over - a.over ||
      a.name.localeCompare(b.name, 'id'),
  );
}

const summaryId = (r: Row) =>
  typeof r.cashierId === 'string' && r.cashierId
    ? r.cashierId
    : `name:${typeof r.cashier === 'string' && r.cashier ? r.cashier : 'Staf'}`;

/**
 * The report with one page of its rows. Without `page` the report is answered whole (UMKMall's agent, PDF, CSV).
 * `rowCount` is the rows of the table (after the cashier pick), `cashierNames` every name in the range.
 */
export function reportPage<R extends { rows: Row[] }>(
  report: R,
  q: ReportPageQuery,
  opts: { perCashier?: boolean } = {},
) {
  if (!q.page) return report;
  const { rows: all, ...rest } = report;
  const rows =
    opts.perCashier && q.shiftCashier
      ? all.filter((r) => summaryId(r) === q.shiftCashier)
      : all;
  const names = all.some((r) => 'cashier' in r)
    ? [
        ...new Set(
          all.map((r) => (typeof r.cashier === 'string' ? r.cashier : '')),
        ),
      ]
    : undefined;
  return {
    ...rest,
    rows: rows.slice((q.page - 1) * q.perPage, q.page * q.perPage),
    rowCount: rows.length,
    page: q.page,
    perPage: q.perPage,
    ...(names ? { cashierNames: names } : {}),
    ...(opts.perCashier ? { cashierSummary: cashierSummary(all) } : {}),
  };
}
