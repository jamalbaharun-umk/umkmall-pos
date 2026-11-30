# Final persona round part 4: catalog errors, recipes, purchasing words (a6, a7)

Unit: U4 follow-up (final persona round, areas a6 and a7). Findings: `/mnt/project-files/qa/persona-final/F-open-a6-a7-a8.md`.

## Goal

When a save is refused, the owner sees why next to the field and which product is in the way. A cooked menu item with no
stock points to Produksi. The recipe form and the purchase screens use everyday words.

## Definition of Done

- [test] a6-11: a SKU or barcode that another product already has answers 409 on the field and names that product, both
  when creating and when changing a product. A category still in use answers `category_in_use` with the number of products
  and what to do (`test/validation-catalog-staff.e2e-spec.ts`). pos-web: a 409 that says what to change never says
  "Muat ulang" (`describe-error.test.ts`, `refusal.test.ts`).
- [qa] L7-05: product form field errors show under the field, and the page scrolls to the field; no dialog appears.
- [test] a7-16: an ingredient has no Harga jual and no wholesale tiers. The hidden price is its cost, at least Rp1
  (`catalog/products/-helpers.test.ts`).
- [test] a7-02: the product list returns `madeInProduction` for a recipe that is not deducted on sale. The tile reads
  "Belum ada stok jadi", and the owner gets "Buka Produksi" (`test/recipe-deduct.e2e-spec.ts`, `-stock.test.ts`,
  `barcode-scan.test.ts`).
- [test] a7-14: "Terbuang" and "Upah" sit under "Pengaturan lanjutan". That section starts open only when the recipe
  already uses them. The yield fields use plain labels and the headline reads "Modal 1 gelas" (`resep/-recipe.test.ts`).
- [test] a6-15: the purchase screens and the activity log say "Belum datang", "Barang datang, tambah stok",
  "Kembalikan ke pemasok", "Terima uang kembali" and "Simpan, barang masuk" (`-debt.test.ts`, `-log-helpers.test.ts`).
- [test] a6-08: a stock count fills from a category or from every stocked product, with blank counts and the system stock
  shown. A scanned barcode or SKU finds its line, or adds one. Blank lines are skipped on save, while a counted zero is
  saved (`stok-opname/-count.test.ts`). Counts and purchases use their own status words.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Not in this part

- a6-16 xlsx import: deferred. The owner decided on 2026-11-28 that import stays CSV only for now.
- a6-18 per-customer price level: this comes in the next part. It needs a migration and a pricing change in the sale.
- a7-06 daily profit swing from monthly costs: this belongs to the reports owner (a8 area).
- L7-02 ingredient stock beside each recipe line: already shipped in part 1 (`stockText`).
