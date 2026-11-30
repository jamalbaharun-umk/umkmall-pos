# UMK-2163: product variants in the CSV import

Unit: U2 catalog (follow-up to variants, design 65, and the import, UMK-2129).

## Goal

An owner who keeps sizes and colours in a sheet can import them as one product with variants, the way the product
screen makes one, instead of as unrelated products.

## Approach

- Two new columns: `Ukuran` (also `size`) and `Warna` (also `color`, `colour`). A row with either is a variant row.
- Variant rows with the same name (ignoring case) are one product. They must:
  - share category, unit and cost price (the group has one of each);
  - name every size × colour exactly once (the product screen's rule); the first row says which ones are missing;
  - leave SKU and barcode empty, since the store numbers each variant itself;
  - stay within 20 sizes, 20 colours and 100 combinations, and a name of at most 80 characters.
- A plain row with a variant product's name is a duplicate. A product with variants is saved whole or not at all: one
  marked row marks the others ("Tidak disimpan: varian di baris N perlu diperbaiki").
- The preview also checks the name against the store's variant groups, so importing the same file again makes
  nothing twice.
- The import saves each group through `VariantsService.create`, the same code path as the product screen (one
  transaction, generated SKUs, opening stock). A stock column on any row makes the group a stocked product.
- pos-web: the sample CSV gains `Ukuran;Warna` and two variant rows, the preview names a variant row
  "Kaos Polos · Hitam S", and the hint says how to fill the columns.

## Definition of Done

- [test] Parsing: a full grid is clean; missing combinations are named; repeats, a plain row with the same name,
  SKU on a variant, and different cost or category are refused; a missing colour is asked for; one bad row marks
  the group (`import.spec.ts`).
- [test] e2e: preview counts, a group saved with prices and opening stock in option order, the same file again
  saves nothing, store B neither sees A's group (404) nor finds its name taken
  (`product-import-variants.e2e-spec.ts`). Revert-red: without the group-name check the re-import test fails.
- [test] pos-web: sample header and `rowName`.
- [cmd] Full local gate.

## Not in this change

Adding sizes to an existing variant product by import, and SKUs or barcodes per variant from the file.
