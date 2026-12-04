# U5 follow-up: query performance, indexes and a load test

Unit: U5 (reports and dashboard; the fixes also touch the shift list, kasbon and the product list). Refs: UMK-1924.

## Goal

The owner asked that every important query be checked for optimisation and indexing, and stress tested. Measure
pos-api at a realistic volume, fix what is slow, and leave a load test anyone can run again.

## Rulings

- **D1 Volume.** One big store (10 000 products, 150 000 sales a year, 3 000 members) beside 60 ordinary stores, so
  every query also proves it reads only its own store's rows: 630 000 sales, 2.2 million lines in all (`perf/seed.sql`).
- **D2 Measure, then change.** 31 routes, 10 workers, 10 s each, before and after (`perf/run.mjs`,
  `perf/results/`). Plans read with `auto_explain`. Only changes a plan proved are made.
- **D3 JIT off** for pos-api's and payment-api's connections (OLTP queries; compilation cost more than the query).
- **D4 Indexes** (migration `0086_query_indexes`): `sale_lines (tenant_id, product_id)`, `sale_lines (tenant_id,
  sale_id)`, `sales (tenant_id, shift_id)`, `sales (tenant_id, member_id) where member_id is not null`. Old single-column
  indexes stay (some queries filter by them without the tenant).
- **D5 Rewrites that keep every answer:** the kasbon report's receipt number is a lateral primary-key lookup; the kasbon
  list joins sales and members on the composite keys; the product list's chip counts read the batches once per product.
- **D7 Sales history default range** (coordinator ruling 2026-12-04, follow-up PR): with no date and no search,
  Riwayat penjualan shows the last 30 store days, with a "30 hari terakhir" chip active and both dates filled in, so its
  summary never adds up every receipt. A search with no date still looks through all time (an old receipt number must
  be found). "Atur ulang" returns to the 30 days. The daily summary table was dropped: measured, it would save ~70 ms.
- **D8 Report pages read in SQL** (coordinator request 2026-12-04, after PR 262). `GET /reports/sales`, `products`,
  `shifts`, `purchasing` and `receivables` with `?page=` read one page with LIMIT/OFFSET; totals, the per-cashier panel,
  the kasbon summary and the row count come from their own aggregate queries, by the same rules as the whole answer.
  A page of a report that stops at `ROW_CAP` never reads past it (`pageWindow`), so `rowCount` and `truncated` are
  unchanged. The sales report reads its lines once per person for the picker, the quantity total, the row count and the
  cashier names (four passes over the lines became two). One change, not a figure: in a page of the sales report
  `cashierNames` (used only to hide the Kasir column in solo mode) lists everyone in the range, also past the cap.
  Without `page` every answer is as before (agent, PDF, CSV).
- **D6 Not changed here:** paging and list screens (thread "Add paging to every table and list"); a default date range
  for the sales history; a daily summary table for reports. Listed in `perf/README.md`.

## Definition of Done

- [test] `test/query-performance.e2e-spec.ts`: the app's connection runs with `jit = off`; the four indexes exist with
  their exact definitions (revert-red: each guard failed with its change removed).
- [test] existing e2e suites for the product list counts (`catalog`, `product-list-sort`, `quick-product`), kasbon
  (`receivables-report`, `receivables`) and shifts stay green.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
- [manual] `perf/run.mjs` before and after on the seeded database; table in `perf/README.md`. The unsold card and report
  no longer time out; no route got slower beyond run-to-run noise.

- [test] pos-web `historyRange` (`-helpers.test.ts`): 30 store days in Asia/Jakarta, a chosen date wins, a search alone
  is all time.
- [qa] Riwayat penjualan at 375 and 1280 px: chip active, dates filled, "Hari ini" then "Atur ulang" returns to 30 days.

## Files

- `apps/pos-api/src/db/db.module.ts`, `apps/payment-api/src/db/db.module.ts` (JIT off)
- `apps/pos-api/src/db/schema/sales.ts`, `apps/pos-api/drizzle/0086_query_indexes.sql` (+ snapshot, journal)
- `apps/pos-api/src/reports/receivables-report.service.ts`, `apps/pos-api/src/receivables/receivables.controller.ts`,
  `apps/pos-api/src/catalog/catalog.service.ts`
- `apps/pos-api/perf/` (seed, load test, README, results), `apps/pos-api/test/query-performance.e2e-spec.ts`
- [test] `test/reports.e2e-spec.ts` "a page read in SQL is exactly the slice of the whole report": every page (2 and 100
  rows, one past the end) of the sales (also one cashier), products, shifts (every summary id, an unknown one) and
  purchasing reports equals the slice of the whole answer, totals and panels included, on a store with two cashiers, a
  closed shift short by Rp1.000, a void and a purchase (revert-red: a wrong product sum and a shift total without the
  voids each fail it). `test/receivables-report.e2e-spec.ts`: every kasbon page for each filter. `report-page.spec.ts`:
  the cap.
- [manual] `perf/run.mjs` paged scenarios before and after (`perf/results/paging-*.json`, table in `perf/README.md`).
