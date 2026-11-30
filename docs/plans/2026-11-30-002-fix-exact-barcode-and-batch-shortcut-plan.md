# Exact barcode lookup and "Pakai n batch" on a short production plan

Goal: two backlog items from the earlier reviews.

## Definition of Done

- [test] `GET /catalog/products?barcode=<code>` returns only products with that exact barcode, in the session's store; a fragment finds nothing; another store gets an empty list (`test/catalog.e2e-spec.ts`, reverted red once).
- [test] The till's scan lookup and the catalogue's duplicate check ask for `barcode=` instead of the substring `q=` (`barcode-scan.test.ts`), so a short code such as 1234 no longer misses its product behind longer codes that contain it.
- [test] `maxBatchesInStock` offers the most batches the stock allows only when stock is the sole reason (`-run.test.ts`, reverted red once).
- [manual] On `/produksi/baru` a short plan shows "Pakai n batch"; pressing it sets the batch count and the plan is read again.

## Files

`apps/pos-api/src/catalog/{catalog.schemas.ts,catalog.service.ts}`, `apps/pos-web/src/lib/barcode-scan.ts`, `routes/kasir/-api.ts`, `routes/produksi/{baru.tsx,-run.ts}`.
