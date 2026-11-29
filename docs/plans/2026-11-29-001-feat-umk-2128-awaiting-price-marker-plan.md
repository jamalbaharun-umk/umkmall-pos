# UMK-2128 follow-up: "Isi harga" lists template products only

Review note on PR 93 (minor 1): "Isi harga" and the Dashboard alert found products by their state (Rp0, off the
till, not an ingredient), so any other product in that state would show there too. No route makes a Rp0 product
today (catalog, import and agent all need a price above 0), but the state is not proof that a template made it.

## Goal

A product waits for "Isi harga" only when a business template made it without a price, and stops waiting once it is
priced or put on sale.

## Design

- `pos.products.awaiting_price` (boolean, default false), migration `0062_product_awaiting_price`.
- The template apply creates its products with `awaitingPrice: true` (an option of `CatalogService.createProduct`,
  never a client field: `ProductCreate` is strict and does not have it).
- `CatalogService.updateProduct` clears it when an update sets a price above 0 or puts the product on sale, so
  "Isi harga" (which goes through it) and the catalog form both end the wait.
- "Isi harga" (`unpricedWhere`) and the setup board's `unpriced` flag also require `awaiting_price`.
- Backfill: rows in the old state (Rp0, inactive, not an ingredient, live) get `awaiting_price = true`, so a store
  that applied a template before this change keeps its list.

## Definition of Done

- [test] A Rp0 product off the till that no template made is not listed and cannot be priced through "Isi harga".
- [test] A template product priced from the catalog stops waiting, also when set back to Rp0 and off later.
- [test] The existing template, price, permission and cross-tenant tests stay green.
- [test] Revert-red: without the `awaiting_price` filter the new test fails.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Not covered

- Template apply in one transaction (PR 93 minor 2) stays as it is: a re-apply completes it.
