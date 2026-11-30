# UMK-2162: recipe ingredients leave stock when the product is sold (design 66)

Unit: U1 (catalog and stock). Design: feature 66 in the launch-readiness designs (persona-approved 30 Nov 2026).
Owner decision 2026-11-30: selling a recipe item deducts ingredient stock (replaces the R1 ruling "costing only").

## Goal

A recipe gets a switch "Potong bahan saat terjual" (off by default). When it is on, selling the product draws the
recipe's ingredients FIFO inside the sale's transaction, the till shows how many portions the stock can make, and a
void gives the ingredients back.

## Rules

- The switch turns on only when every ingredient (sub-recipes expanded) is a stocked type that has had stock at
  least once; otherwise 422 `INGREDIENT_STOCK_MISSING` with `missing` ("Isi stok bahan dulu: …"). It is refused while
  the product still holds stock of its own (`PRODUCT_HAS_STOCK`): a product sells either from its own batches or from
  its ingredients, never both. Production of a recipe that deducts on sale is refused (`RECIPE_DEDUCTS_ON_SALE`).
- At a sale, per line: units per ingredient = portion share × base quantity, rounded up once per line.
  - An ingredient that has had stock is drawn (`StockService.consume`, reason `sale`, ref = the sale).
  - An ingredient whose stock was never filled is not drawn and does not refuse the sale; its known unit cost
    (latest purchase or manual cost) is added to the line's cost.
  - Too little stock of a drawn ingredient, summed over all lines, refuses the sale: 422 `INGREDIENT_SHORT` on
    `lines.<i>.qty`, "Telur tinggal 3 butir, penjualan ini butuh 4", with `ingredient`, `unit`, `available`, `needed`.
- Locks: the recipes' shared advisory lock, then ingredient batches in id order, then the products' own.
- A void restores every `sale` movement of the sale, ingredient draws included (`restoreSale`, unchanged).
- The till (`GET /catalog/products`) answers `deductsIngredients` and `makeable` (portions the drawn ingredients make,
  `null` when none is drawn yet).

## Definition of Done

- [test] `src/recipes/deduct.spec.ts`: portion share through sub-recipes and waste, rounding once per line, portions
  from stock.
- [test] `test/recipe-deduct.e2e-spec.ts`: switch rules (missing stock, own stock), FIFO draw and line cost, short
  refusal changes nothing, void restores, never-filled ingredient sells at known cost, `makeable` and `null`,
  production refused, switch off, cross-tenant 404, 422 on a bad body.
- [test] Revert-red: drawing nothing in `planSale` fails 4 of the e2e tests.
- [cmd] `npm run lint && npm run typecheck && PGTEST_DB=pos_eb npm test && npm run build`.
- [qa] PR 2 (pos-web): switch on the recipe page (refused: "Isi stok bahan dulu" with the list and "Ke Pembelian"),
  till tile "Bisa dibuat N" / grey "Bahan kurang" (disabled) / "Stok bahan belum diisi, tetap bisa dijual", cart hint
  "Bahan hanya cukup untuk N", dialog "Stok bahan tidak cukup" (Tutup; "Ke Pembelian" for the owner), at 360 and
  1280 px. Done in Chromium against the dev API; the "belum diisi" tile is covered by unit tests only.
- [test] `routes/kasir/-stock.test.ts`, `routes/resep/-recipe.test.ts`, `lib/barcode-scan.test.ts`.
- Review nit from PR 150: drawn ingredients and products sold from their own stock are locked in one id-ordered pass.

## Files

- `src/db/schema/recipes.ts` (`deduct_on_sale`), migration `recipe_deduct_on_sale`.
- `src/recipes/deduct.ts`, `ever-stocked.ts`, `recipe-stock.service.ts`, `recipes.service.ts`, `recipes.controller.ts`.
- `src/sales/sales.service.ts`, `sales.module.ts`; `src/catalog/catalog.service.ts`, `catalog.module.ts`;
  `src/production/production.service.ts`.
