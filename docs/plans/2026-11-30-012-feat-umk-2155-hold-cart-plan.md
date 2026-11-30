# UMK-2155 Hold a cart ("Tahan keranjang")

Epic UMK-1924, feature 56 of the launch-readiness design (persona-approved).

## Goal

A cashier can put the current cart aside to serve someone else and open it again later, on this device or another.
A cart that is open survives a reload (already kept per tab by `-cart.ts`; unchanged).

## Definition of Done

- [test] `POST /holds` keeps product ids, units, quantities, note, discount kind/value and the customer id; no price, no stock, no voucher, no receipt number.
- [test] The number is the store's daily hold counter (`takeNumber('hold')`), shared with "Menunggu #n" so they never collide.
- [test] A hold lives to the end of the next store day; an expired one is not listed and cannot be opened.
- [test] Opening (`POST /holds/:id/take`) deletes and answers the cart in one statement: two cashiers never both get it.
- [test] Store B gets 404 on store A's hold ids (take, delete) and its list is empty; a product or customer id of another store is refused.
- [test] 422 on bad input, 403 without `sales.create`, 409 `HOLDS_FULL` at 30 live holds.
- [cmd] `cart_holds` has RLS and `tenant_id`; the purge covers it (discovered at runtime, `test/db.e2e-spec.ts`, `test/purge.e2e-spec.ts`).
- [test] Wording helpers: label "Tahan #3 · 14.05", notice of lines left out.
- [qa] On the till: "Tahan keranjang" and "Daftar tahanan (n)" under Catatan; list with Buka / Hapus tahanan; opening needs an empty cart; toast on success, error dialog on failure.

## Files

`apps/pos-api/src/holds/holds.controller.ts`, `db/schema/holds.ts`, migration `0064_cart_holds`, `test/holds.e2e-spec.ts`;
`apps/pos-web/src/routes/kasir/{-holds.tsx,-holds-helpers.ts,-api.ts,index.tsx}`.

## Not in this unit

Prices are not stored: the existing quote and the sale recompute them. A stock change shows through the till's existing
"stok" warning when the cart is opened.
