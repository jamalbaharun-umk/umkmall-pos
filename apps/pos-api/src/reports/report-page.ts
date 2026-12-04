import { z } from 'zod';

/**
 * Report tables page on the server (design 71 rule 5). The figures above the table (totals, the cashier filter,
 * the per-cashier panel, whether a cashier column is shown) are computed from every row of the range by their own
 * queries; the rows are read one page at a time (LIMIT/OFFSET in SQL). PDF and CSV keep reading the whole report.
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

/** A paged request: `page` is set. */
export type PageArgs = ReportPageQuery & { page: number };

export const isPaged = (q: ReportPageQuery): q is PageArgs => q.page != null;

/**
 * LIMIT and OFFSET of one page. With `cap` (the reports that stop at `ROW_CAP` rows) a page never reaches past the
 * cap, so a paged answer holds exactly the rows the whole answer holds.
 */
export function pageWindow(q: PageArgs, cap?: number) {
  const offset = (q.page - 1) * q.perPage;
  const limit =
    cap == null ? q.perPage : Math.max(0, Math.min(q.perPage, cap - offset));
  return { offset, limit };
}

/** The paging fields of an answer. `rowCount` is the rows of the table (after the cashier pick). */
export const pageFields = (q: PageArgs, rowCount: number) => ({
  rowCount,
  page: q.page,
  perPage: q.perPage,
});

/** Each name once, in the order of its first row (the order the whole answer's rows give). */
export const namesInOrder = (names: string[]) => [...new Set(names)];
