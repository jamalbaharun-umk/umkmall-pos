# G1a: Daftar belanja (restock list sent to the supplier by WhatsApp)

Growth PRD "Tokolio: fitur pertumbuhan 10.000x", unit G1a (owner 2026-12-15 "lakukan semua poin").
Design 83 (persona round 1: 92% ya, approved) with findings B1 to B9 folded in.

## Goal

The owner (or anyone with `purchasing.manage`) sees what to buy now, grouped by the supplier they last bought each
product from, in the unit they bought it in, and sends one supplier its whole order as a draft purchase plus a
WhatsApp message. The POS never sends anything itself (wa.me link only) and never buys: the draft goes through the
existing Pembelian flow.

## Rules

- A product is listed when it is stocked, active, and out of stock, at or under its reorder point (`stock_alert`), or
  short of the expected use for the chosen days. Expected use = units sold or used in production over the last 28
  days, scaled to the days (3, 7 or 14 on screen; 1 to 60 by API), rounded up.
- Count to buy = expected use + reorder point − on hand (at least 1), rounded up to whole buying units.
- Supplier, unit and price come from the last approved purchase line; a deleted supplier or unit falls back (no
  supplier group; base unit with the price per base unit rounded up). No purchase: cost price, no supplier.
- A cheaper price at another supplier in the last 180 days is shown with its source (supplier, date) (B9).
- Paging is over supplier groups, so a supplier's order is never split across pages.
- The message names products and counts only, never prices (B7: the message says "draf"/order, prices stay in POS).
- Totals are always computed from the counts on screen (B1). A count over twice the suggestion (or +5) warns (B6).

## Definition of Done

- [test] `suggest()` unit tests: inclusion, rounding to buying units, minimum 1, zero usage.
- [test] `GET /restock` e2e: grouping and order, estimates, cheaper supplier, deleted supplier, paging by group,
  days=28, 422 on bad input (days 0/61, unknown key `tenantId`), 403 for a cashier without `purchasing.manage`,
  200 with it, cross-tenant: store B sees none of store A's products.
- [test] pos-web `-restock.test.ts`: count parsing, warning, unit label, message text, draft body, group total.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
- [qa] Mac browser: /belanja desktop and phone, day chips, stepper, Simpan ke Pembelian (draft appears in Pembelian),
  Kirim lewat WhatsApp (preview, draft saved, wa.me link), no-phone and no-supplier groups, empty state.
- [manual] README feature row and chapter 7 step.

## Files

- `apps/pos-api/src/restock/` (`suggest.ts`, `restock.service.ts`, `restock.controller.ts`, specs),
  `apps/pos-api/test/restock.e2e-spec.ts`, one line in `app.module.ts`.
- `apps/pos-web/src/routes/belanja/` (`index.tsx`, `-api.ts`, `-restock.ts`, `-restock.test.ts`), one line in `nav.ts`.
- `README.md`.

## Not in this unit

Partner suppliers, group buying and pay later (G1b, flag off, needs a licensed partner and an owner decision). The
Asisten proposing this list (G2a).
