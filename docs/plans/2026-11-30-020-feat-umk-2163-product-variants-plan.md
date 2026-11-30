# UMK-2163: product variants (size and colour), design 65

Unit: U2 catalog (follow-up). Design: features 48-66, feature 65 "Varian produk", approved by the personas and the
owner on 30 Nov 2026.

## Goal

A clothing store sells "Kaos Polos" in 4 sizes × 2 colours as one product with 8 variants instead of 8 hand-made
products. Each variant has its own price and stock; the till shows one tile and a size/colour picker.

## Approach

A variant IS a product. `pos.product_variant_groups` (new, tenant table, RLS) holds the name and the option lists
(`sizes`, `colors`, in the owner's order); `pos.products` gains `variant_group_id`, `variant_size`, `variant_color`.
Each combination is an ordinary product row ("Kaos Polos Hitam S", own SKU), so sales, stock, FIFO cost, reports,
receipts, voids and the purge need no change.

- `POST /catalog/variant-groups` (`catalog.manage`): name, category, optional cost, sizes, colours and exactly one
  line per combination (price, opening stock). The id is chosen by the screen's draft: a repeat answers the group it
  made (no second set). At most 100 combinations.
- `GET /catalog/variant-groups/:id` (any session, also the helper till): options and variants with stock.
- `POST /catalog/variant-groups/:id/variants`: new sizes/colours; exactly the new combinations.
- `PATCH /catalog/variant-groups/:id/variants/:productId`: price (through the product rules) and a stock count; a count
  different from on-hand is a stock correction (`opname`).
- Product list and detail answer `variantGroupId`, `variantGroupName`, `variantSize`, `variantColor`.
- Search matches every word (UMK-2165 rule in design 65): "kaos hitam" finds "Kaos Polos Hitam S".
- Not agent routes. Not in the CSV import yet (follow-up).

pos-web: `/catalog/products/varian` (options as chips, "Ukuran 4 × Warna 2 = 8 kombinasi", then every row with
"Harga semua"/"Stok semua", tap a row to change one, "Simpan semua"; the draft is kept on the device until saved),
`/catalog/products/varian/$groupId` (change one variant, add sizes or colours), a variant panel on the product page,
"Produk varian" on the product list, and at the till one tile per group with the picker (out-of-stock grey, 44 px
chips, "Masukkan ke keranjang").

## Definition of Done

- [test] One product per combination with its own price and opening stock, in the owner's order (variants e2e).
- [test] The same draft sent twice makes one set.
- [test] A line list that does not match the options, a duplicate, an unknown option, >100 combinations, cost above
  price: 422.
- [test] Adding a size makes only the new combinations; an existing one again: 422.
- [test] Changing one variant's price and stock (down and up).
- [test] Selling a variant lowers only its stock.
- [test] A cashier reads a group, cannot create or change one (403).
- [test] Cross-tenant: store B gets 404 on A's group for read, add, update; A's draft id from B: 409. Revert-red
  proven by dropping the tenant filter of the group read.
- [test] Purge seed includes a variant group; the helper-route pin lists `GET /catalog/variant-groups/:id`.
- [test] pos-web: combinations, count line, chip add rules, "Harga semua", request body, picker availability, till
  tiles and word search.
- [qa] 360/375 px and 1280 px: wizard, group page, till picker (Playwright walk, screenshots).

## Files

- `apps/pos-api/src/db/schema/catalog.ts`, `drizzle/0067_product_variants.sql`
- `apps/pos-api/src/catalog/variants.{schemas,service,controller}.ts`, `catalog.service.ts`, `catalog.module.ts`
- `apps/pos-api/test/variants.e2e-spec.ts`, `test/purge.e2e-spec.ts`, `src/guards.spec.ts`
- `apps/pos-web/src/routes/catalog/products/-variants.ts`, `varian/`, `$id/index.tsx`, `index.tsx`, `catalog/-api.ts`
- `apps/pos-web/src/routes/kasir/-variant-tiles.ts`, `-variant-picker.tsx`, `index.tsx`, `-api.ts`

## Not in this change

CSV import "Varian" column; agent tools; the helper till still lists variants one by one; turning an existing
product into the first variant (the old product stays until the owner switches it off).

## Follow-ups from the PR 149 review

- [test] Adding a size after one variant was deleted makes only the combinations with a new option; the deleted one is
  never asked for again (API e2e, revert-red proven; web `takenKeys`).
- [manual] The group page says that renaming one variant on its product page does not rename the others (there is no
  group rename).
- [qa] 360x640 and 640x360: no horizontal overflow on the wizard and group page; the till picker keeps its buttons
  on screen (options scroll), and the chosen chip is filled with a check mark.
