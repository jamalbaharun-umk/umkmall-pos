# G2b: Katalog online and Pesanan masuk (plan 2026-12-15-006)

Growth plan unit G2b (thread "Build Tokolio's 10,000x growth features"), design 88a/88b (simulated persona rounds 1
and 2: 100% ya, 0 blockers; findings K1-K8 fixed, K8 "menunggu N menit" built here).

## Goal

A store opens a public page of its "Siap tampil" products. A buyer picks items and sends the order to the store by
WhatsApp (wa.me, no API). The order carries a 4-letter code; the till sees it under "Pesanan masuk", matches the code
to the WhatsApp chat and accepts it into a held cart that is paid at the till as usual.

Confirmation method: the order code checked by the cashier (recommended option of the owner's decision card; no OTP,
no WhatsApp Business API). If the owner picks another option, this unit changes.

## Rules

- Public routes (`/public/catalog/:slug`, `…/products/:id/image`, `…/orders`) have no session; the tenant comes from
  the page address only, and every read is limited per network address (240 a minute) before the database.
- The page shows name, price, first photo and "Habis" (hidden when the owner turns "Tampilkan tanda Habis" off). Never
  cost, stock counts, customers or totals.
- An order is priced by the server from today's prices, refused for a hidden or sold-out product, capped at 5 an hour
  per address (HMAC of the address, never the address) and 100 waiting per store, and kept 24 hours.
- Accepting makes a held cart (`HoldsService.create`, key `catalog-order:<id>`, so a repeat answers the same hold); a
  product deleted since the order is left out, none left answers 409. The till prices and takes stock only at Bayar.
- Settings are owner-only (kind check). Orders: `sales.create`. Accept and reject write audit rows
  (`catalog_order_accept`, `catalog_order_reject`; ids, counts and reason codes only), settings `catalog_settings_change`.
- Tables `catalog_settings`, `catalog_orders` (migration 0104): `tenant_id`, RLS, purge seed rows.

## Definition of Done

- [test] `test/catalog-online.e2e-spec.ts`: closed until a WhatsApp number, only ready products, Habis switch, server
  prices, refusals, per-address cap, accept once into a hold, reject with reason, 24-hour expiry, K8 wait, deleted
  product left out, owner-only settings, `sales.create`, cross-tenant 404 and foreign product refused (6 tests).
- [test] `src/catalog-online/rules.spec.ts`; pos-web `-wa.test.ts`, `-katalog.test.ts`, `-pesanan.test.ts`.
- [test] revert-red: per-address cap and the tenant filter of an order each fail a test when removed.
- [qa] Browser (Playwright, local pos-api + pos-web): buyer flow on a Pixel 7 (search, Habis, name required, delivery
  address, WhatsApp link with the code), till accept into the cart and reject dialog on desktop and phone, settings
  page, Dasbor card linking to `/kasir?pesanan=daftar`. No console errors.
- [manual] Mac QA with the real phone WhatsApp before go-live.

## Review follow-ups (PR 333 review)

- The caps (5 an hour per address, 60 an hour per store, 100 pending) are counted and the order inserted under one
  advisory lock per store (`pg_advisory_xact_lock(hashtext('pos.catalog_orders'), hashtext(tenant))`); a full store
  answers 409 `store_busy`.
- `POST /catalog-orders/reject-all` (`sales.create`): "Tolak semua" with one reason, one audit row with the count.
- A closed page answers `{ state: 'closed' }` only. The photo route sends `Content-Security-Policy: default-src
  'none'; sandbox` and has its own limit (1,200 a minute per address; page reads stay 240).
- Expired orders are deleted for every store by a job (`POS_CATALOG_SWEEP_INTERVAL_SECONDS`, 3600; 0 in tests).
- The owner page says which store details become public.
- [test] three more e2e tests (parallel orders, store caps and Tolak semua, sweep and photo headers); revert-red: without
  the advisory lock, 8 of 10 parallel orders pass the 5 cap.
- [qa] Browser: Tolak semua on a Pixel 7, closed page without the store name, settings notice. No console errors.

## Not in this unit

Online payment, WhatsApp Business API, customer accounts on the page, kasbon from the page (kasbon stays for customers
already in Pelanggan, chosen at the till).
