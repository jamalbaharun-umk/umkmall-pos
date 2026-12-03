# U5: category filter on Laporan produk, "Tidak laku 30 hari"

Owner decision 2026-12-03 ("setuju semua"), from persona round R10 (a8-15, r10-a8-02). Commission per staff
(r10-a8-03) is deferred until after the pilot.

## Goal

1. An owner sees one product group's sales: Laporan produk takes a category (`?category=<id>`).
2. An owner sees the stock that does not sell: products with stock above zero and no net sale in the last 30
   store days, with the stock's value at its batch cost, on Laporan produk and as a dashboard card.

## Rules

- The category narrows the rows only. The order discount, the voucher, tax and rounding belong to a receipt, not to a
  category, so the store totals stay as they are; `rowTotals` (qty, sales, cost, grossProfit) is the sum of the
  rows shown, and the screen shows it as the total when a category is picked.
- "Tidak laku" = type `product`, live, on hand > 0, no positive net base qty in `lineRows` over
  `[today - 29, today + 1)` in the store's timezone (a sale voided in the window does not count), and created before
  the window started (a product added this month is not dead stock). Value = Σ `qty_remaining × unit_cost` of its
  batches. `lastSoldAt` = the last final sale's `paid_at` date, or null ("Belum pernah terjual").
- Both read routes are behind `reports.view`; the tenant comes from the session only.

## Definition of Done

- [test] `GET /reports/products?category=` narrows rows, answers `rowTotals`, `categories`, `category`; 422 on a bad id; another store's category gives no rows.
- [test] `GET /reports/unsold` lists only unsold stocked products, value from batches, voided sale counts as unsold, new product left out, `category` filter, cross-tenant.
- [test] `GET /reports/widgets/unsold?limit=` cuts rows, keeps `total` and `value`.
- [test] pos-web: category select builds the query; unsold wording.
- [qa] 360 and 800 px: Laporan produk with a category, the Tidak laku section, the dashboard card.
- [cmd] lint, typecheck, test, build.

## Files

- pos-api: `src/reports/reports.service.ts` (`products`, `unsold`), `reports.controller.ts`, `reports.schemas.ts`,
  `dashboard-widgets.controller.ts`; tests in `test/reports-unsold.e2e-spec.ts`.
- pos-web: `routes/laporan/$jenis.tsx`, `-api.ts`, `-unsold.ts` (+ test), `-dashboard/cards.tsx`, `-dashboard/api.ts`.
