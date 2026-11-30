# UMK-2141: recipe cost and layout fixes from the 30 Nov Mac QA

Goal: fix the findings of the local browser QA at main fd74d7e that belong to recipes, production and layout.

## Definition of Done

- [test] An ingredient with only its own `costPrice` is costed from it (`source: 'product'`); a manual cost beats it and a purchase beats both (`test/recipes.e2e-spec.ts`, reverted red once).
- [test] The recipe screen shows the product source text and the editor's picker marks an already-used ingredient (`-recipe.test.ts`).
- [cmd] pos-web vitest and tsc, pos-api tsc and recipe specs pass.
- [manual] 1: "Pakai harga modal" is disabled while a price is missing or an ingredient is deleted; the Margin card shows a dash until the cost is complete.
- [manual] 3: the production detail and recipe detail grids use `minmax(0, …)` columns, so a panel cannot be wider than its column at 375 px.
- [manual] 4: "Tambah bahan" scrolls the new row into view; the quantity field names the ingredient's unit; ingredients used in other rows are disabled in the picker. The recipe page's "Produksi" already links to `/produksi/baru?recipeId=` (the button is disabled when the recipe is used as a sub-recipe); not changed.
- [manual] 6: purchase order lines are narrower, so the delete button stays inside the panel at 1024 px (not re-checked at 768 px).
- [manual] 7: the listed buttons get `min-h-11` (44 px).
- [manual] 8: with no camera, "Coba lagi" is the primary button, "Tutup" is secondary.
- Not in this change: item 5 (signed-out `/mulai`, `/catalog/products/impor`, `/pengaturan/panduan`), which belongs to the onboarding work.

## Files

`apps/pos-api/src/recipes/{cost.ts,recipes.service.ts}`, `apps/pos-web/src/routes/{resep,produksi,pembelian,kasir,staf,stok-opname,catalog/products}/…`, `components/barcode-scanner.tsx`.

## Retest follow-up (Mac, 587c481)

- [manual] Item 6 at 768 px: the purchase form stacks its lines (card layout) below `lg` instead of below `sm`, and its header fields go two-up only from `lg`, so nothing sits outside the panel beside the sidebar.
- [manual] Item 7: "Hubungkan" on `/staf/perangkat` goes through `ActionRow` (44 px, 12 px radius).
- [manual] Item 8: on the no-camera sheet "Coba lagi" is written last (primary), so a phone stacks it on top.
