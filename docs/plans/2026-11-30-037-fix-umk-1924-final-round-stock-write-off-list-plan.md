# Final persona round: write off stock, product list sort and the clearance price (part 3)

Unit: U4 follow-up (final persona round, area a6 and a7). Findings: `/mnt/project-files/qa/persona-final/F-open-a6-a7-a8.md`.

## Goal

An owner can take damaged, lost, expired or own-use goods out of stock without a full stock count, sees that loss in
Untung rugi, finds what to sell first in the product list, and may sell below cost on purpose with a clear warning.

## Definition of Done

- [test] Write-off: `POST /stock/products/:id/write-offs` (`catalog.manage`, `Idempotency-Key`) takes `qty`, a reason
  (`damaged`, `lost`, `expired`, `own_use`) and a note, draws batches oldest first, keeps the cost, shows in the history
  with its reason, and adds its cost to Susut stok outside the stock-count floor; more than on hand is 409, a replay
  answers the first result, a cashier 403, another store 404 (`test/stock-write-off.e2e-spec.ts`).
- [test] Product list: `sort` newest, name, stock, price; `stock=expiring` lists products with a batch ending within 30
  days, counted in `stockCounts.expiring` (`test/product-list-sort.e2e-spec.ts`).
- [test] A selling price below cost is accepted on create and update with a `selling_below_cost` warning; the agent and
  quick create still refuse it (`test/catalog.e2e-spec.ts`, `test/validation-catalog-staff.e2e-spec.ts`).
- [test] The form's below-cost text, the cost per unit from a pack price and the type help
  (`products/-helpers.test.ts`), the write-off input rules (`$id/-write-off.test.ts`).
- [qa] Product detail: "Kurangi stok" (24 to 22 PCS), history shows "Kedaluwarsa: ...".
- [qa] Product list at 1280 and 375: search, sort and category on one row, the stock segments and the cost chip on the
  next, page size 25/50/100.
- [qa] Product form: "Beli per dus?" fills the cost from a pack price; a below-cost price shows a warning, not an error.
- [qa] Product photos and the store logo are shrunk before upload (`lib/shrink-image.ts`).
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Files

- pos-api: `db/schema/stock.ts` (`write_off` reason, `stock_write_offs`), migration `0073`, `stock/*`,
  `catalog/catalog.schemas.ts`, `catalog/catalog.service.ts`, `catalog/pricing.ts`, `reports/reports.service.ts`,
  `expenses/profit-loss.service.ts` (label), `agent/tools.ts` (one description), tests above.
- pos-web: `routes/catalog/-api.ts`, `routes/catalog/products/` (`index.tsx`, `-form.tsx`, `-helpers.ts`,
  `-pack-cost.tsx`, `-stock-reasons.ts`, `$id/index.tsx`, `$id/-write-off*.ts(x)`), `lib/validate.ts`,
  `routes/pengaturan/index.tsx` (logo), `routes/laporan/untung-rugi.tsx` (one sentence on Susut stok).

## Notes

- A write-off is its own table so the history can name the reason; it is not a stock count and is not netted against a
  surplus.
- The dashboard's "Segera kedaluwarsa" card can link to `/catalog/products?stock=expiring` (a8 owner).
