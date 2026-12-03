# V3-13: "Tampilkan di Etalase" per product (design 70)

Refs: UMK-1924. Design 70 (persona-approved, VERDICT-67-70-R2).

## Goal

The owner chooses which products are ready for UMKMall's Etalase: one switch in the product form, and several at
once from the product list. Until UMKMall's Etalase is live, every screen says so ("Etalase belum aktif") and a chosen
product is labelled "Siap tampil". What leaves the POS later is name, photo, selling price and in stock or not: never
the cost or the stock count. The feed UMKMall will read is built with the Etalase itself, not here.

## Definition of Done

- [test] `products.storefront` defaults to false; create and `PATCH /catalog/products/:id` take `storefront`, and
  turning it on is refused (422 `STOREFRONT_NOT_ALLOWED`) for a product that is inactive, an ingredient or priced Rp0,
  judged on the saved result. An agent's product create cannot set it (`AgentProductCreate`).
- [test] A product that stops being eligible keeps the owner's choice but leaves "Siap tampil"
  (`GET /catalog/products?storefront=ready`) until it is eligible again.
- [test] `PUT /storefront/products` `{ productIds, show }` (`catalog.manage`, at most 100): shows only eligible
  products and counts the others by reason, hides all; another store's or a deleted id counts as `missing` and is
  never touched; a cashier gets 403.
- [test] pos-web pure helpers: lock reasons, label, the count preview ("Dari 3 produk: 2 bisa, 1 tidak aktif"),
  the toast after a bulk action.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
- [qa] Form: switch locked with its reason; "Belum ada foto" hint; the below-cost warning only for `reports.view`.
  List: "Siap tampil" filter, "Etalase belum aktif" notice, "Pilih beberapa" with check boxes, count, "Batal pilih",
  confirm with the count, on phone and desktop.

## Files

- pos-api: `db/schema/catalog.ts` (column), migration `0084_product_storefront`, `catalog/` (field, filter, checks),
  new `src/storefront/` (rules and the bulk route).
- pos-web: `routes/catalog/products/-form.tsx`, `index.tsx`, `-storefront.ts`, `-storefront-select.tsx`,
  `routes/catalog/-api.ts`.
