# U3 follow-up: the till finds every product (server search, paging, offline catalog)

Unit: U3 (cashier). Refs: UMK-1924.

## Goal

The till loaded the first 100 active products once and searched them in the browser, so a store with more than 100
products could not find, scan by name, or browse the rest. The till now asks pos-api for what the cashier looks for,
pages the grid, and keeps a copy of the whole sellable catalog on the device for use without signal.

## Rulings

- **D1 pos-api list filters.** `GET /catalog/products` gains `active` (`true`/`false`), `ids` (comma-separated, at
  most 100 uuids; a cart or a hold restored with products past the first page), `variantGroupId` (a variant tile's
  rows) and `facets=categories` (answers `categories: [{ id, name, count }]` over the same filters except the category,
  stock, cost and storefront ones, so the till's tabs list only categories that have something to sell). Tenant from the
  session as always: another store's ids answer nothing.
- **D2 First page.** The loader asks `use=sale&active=true&perPage=100&facets=categories` (newest first, as before).
  Inactive products no longer take slots of the first page.
- **D3 Browse and search.** With no search and "Semua", the grid shows the first page. A search (250 ms pause) or a
  category asks pos-api (`q`, `categoryId`), 100 a page; "Muat lagi" asks the next page while pos-api says more exist.
  The grid says how many it shows of how many. The newest answer wins (older ones are dropped). After a sale the loader
  reloads and the open search asks again (fresh stock).
- **D4 Offline catalog.** The device keeps every active sellable product (up to 5,000, 100 a page) in IndexedDB, per
  signed-in actor, filled in the background while the till is open with signal and refreshed after 30 minutes. It is
  not in localStorage, so it never competes with the sale outbox for space. Sign-out and switching cashier wipe it with
  the other offline caches. Without signal (or a search that gets no answer) search, category and barcode scan answer
  from it, and the grid says "Tidak ada sinyal. Produk dari HP ini, bisa belum terbaru." pos-api still checks every
  price and stock when the queued sale is sent.
- **D5 Restore.** A saved cart and a reopened hold resolve products past the first page by `ids` (online) or from the
  device catalog (offline); only a product found nowhere drops its line, as before.
- **D6 Variants.** Opening a variant tile asks the group's sellable rows (`variantGroupId`), from the device catalog
  offline, so a variant on another page can be sold.
- **D7 Keyboard scanner in the search field.** Enter treats the text as a barcode when no shown product matches it by
  name or SKU (pos-api's search also matches barcode substrings, which must not hide a scan).
- **D8 Helper till** uses the same search (the product list is a helper route); it has no category tabs.

## Definition of Done

- [test] pos-api e2e: `active`, `ids`, `variantGroupId`, `facets=categories` filter and count correctly; store B gets
  nothing for store A's ids or group; a bad `ids` value answers 422.
- [test] pos-web unit: path builder, offline filter and barcode match on the device catalog, merge of known products,
  the device catalog's freshness and per-actor scope (in-memory store).
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build` green.
- [manual] A store with more than 100 products finds an old product by name and by category at the till; offline, the
  same search answers from the device.

## Files

- `apps/pos-api/src/catalog/catalog.schemas.ts`, `catalog.service.ts`; `apps/pos-api/test/till-catalog.e2e-spec.ts`.
- `apps/pos-web/src/routes/kasir/-catalog.ts` (pure), `-catalog-cache.ts` (IndexedDB), `-use-till-catalog.ts` (hook),
  `-api.ts`, `index.tsx`, `-helper-till.tsx`, `-variant-picker.tsx`; `lib/scoped-store.ts` (wipe).
