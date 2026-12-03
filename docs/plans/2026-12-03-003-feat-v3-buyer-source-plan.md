# V3-08: buyer source at the till and its report (design 68)

Refs: UMK-1924. Design 68 (persona-approved, VERDICT-67-70-R2).

## Goal

A store can record where a buyer came from (walk-in, Instagram, WhatsApp, TikTok, marketplace, other) on each sale,
and the owner sees revenue without tax and the number of sales per source for this month or last month, with a PDF.
The feature is off until the owner turns it on, and choosing a source is always optional for the cashier.

## Definition of Done

- [test] `sales_settings.buyer_source_enabled` defaults to false; `PUT /buyer-sources/setting` needs `catalog.manage`.
- [test] `POST /sales` keeps `buyerSource` only while the setting is on; an unknown
  value answers 422. (An agent sale has no such field in `AgentSaleInput` and the insert drops it for `kind: agent`.)
- [test] `GET /buyer-sources/report` (`reports.view`) counts completed sales only, by `paid_at`, revenue without tax,
  "Tidak diisi" last; a cross-tenant store sees none of another store's sales.
- [test] `GET /buyer-sources/report/pdf` answers a PDF.
- [test] pos-web pure helpers: the pay-screen row (choose, change, clear, skip) and the report (periods, empty state,
  bar width, sale counts).
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
- [qa] Pay screen on phone and desktop: the folded row opens a sheet of six options with "Lewati"; the report shows
  bars with "Tidak diisi" in grey.

## Files

- pos-api: `db/schema/sales.ts` (column, setting, check), migration `0083_buyer_source`, `sales/` (input, insert,
  settings), new module `src/buyer-sources/`, `reports/export/report-pdf.service.ts` (`custom`).
- pos-web: `routes/kasir/-buyer-source*.ts(x)`, `routes/kasir/index.tsx`, `routes/pengaturan/` (card in tab
  "Aplikasi"), `routes/laporan/asal-pembeli.tsx` and `-asal-pembeli.ts`, report tabs, `nav.ts`, `guides.ts`.

## Not in scope

Sales recorded by the agent (`record_sale`) never carry a buyer source.
