// UMK-2385 design 76 "Omzet per jenis pesanan": pure parts of the report screen, tested apart. The period, bars and
// sales words are the buyer-source report's (design 68), so both reports read the same.
export type OrderKindRow = { kind: string; label: string; ojol: boolean; sales: number; revenue: number }
export type OrderTypeReport = { from: string; to: string; totals: { sales: number; revenue: number }; rows: OrderKindRow[] }

/** Nothing to show: no sale in the period carries an order type ("Tanpa jenis" alone is not a report). */
export const isEmptyOrderReport = (r: OrderTypeReport) => r.rows.every((x) => x.kind === 'unset' || x.sales === 0)

/** The rows worth a line: every kind with sales, then "Tanpa jenis" last when it has any. */
export const shownRows = (r: OrderTypeReport) => r.rows.filter((x) => x.sales > 0)

/** All three ojol apps together, the figure the owner compares with "Makan di sini" and "Bungkus". */
export function ojolTotal(r: OrderTypeReport): { sales: number; revenue: number } {
  return r.rows.filter((x) => x.ojol).reduce((t, x) => ({ sales: t.sales + x.sales, revenue: t.revenue + x.revenue }), { sales: 0, revenue: 0 })
}
