---
title: "fix: buy ingredients per kg, one recipe cost, deduct-on-sale in one step, recipe save without signal (R9 a7)"
type: fix
status: done
date: 2026-12-01
unit: U4
---

# Recipes and ingredient purchases (R9 a7)

## Goal

These findings come from the R9 persona round (`r9-a7-recipes-expenses.json`). The owner asked for all of them to be fixed, minor ones included.

- **r9-a7-01 (major):** an ingredient counted in gram could be bought only per gram, at "Rp15". The purchase line needs a kg or liter choice.
- **r9-a7-02 (minor):** the recipe detail showed two cost numbers and suggested cutting the selling price by 47%.
- **r9-a7-03 (minor):** before "Kurangi stok bahan setiap terjual" could be turned on, a product with stock had to be zeroed through Hitung stok.
- **r9-a7-04 (minor):** Produksi was refused while the switch was on, and nothing explained why.
- **r9-a7-05 (minor):** saving a recipe without signal was refused, and the form was not kept.

## Rulings

- **Purchase per measure (r9-a7-01).** A purchase line can name a `measure` (`kg`, `ons` or `liter`) instead of a product unit. The measure must match the product's base unit (gram for kg and ons, ml for liter); otherwise pos-api answers 422. A line that names both a unit and a measure also answers 422.
  - The line keeps the same snapshot as a product unit: `unitName`, `unitQty` (1000 or 100), `unitCount` and `unitPrice`.
  - Stock is added in base units, and the cost per base unit rounds up, as for product units.
  - In pos-web, a gram or ml product starts on its largest measure. The price is prefilled from the cost per base unit times the measure, when the field is still empty.
- **One cost on the recipe (r9-a7-02).** The Harga jual tile no longer shows a second Rp amount. It only says whether the catalogue cost matches the recipe. The button reads "Samakan modal produk".
  - "Ubah harga jual jadi …" is offered only when the suggested price is above the current one. Below it, the copy says the current price already gives more profit.
- **Zero and enable in one step (r9-a7-03).** The own-stock alert offers "Nolkan stok produk dan nyalakan". One confirm says what zeroing means: a stock count of 0, which lands in Susut stok. The page then writes and approves a stock count with reason "Dijual dari bahan resep", and turns the switch on.
  - pos-api checks the switch again, so a sale in between is still refused with its own message.
- **Two named modes (r9-a7-04).** Above the switch, the page says "Cara stok produk ini: Produksi dulu" or "Jual langsung dari bahan", and explains both modes in one line each.
- **Recipe kept on the device (r9-a7-05).** When saving fails for want of signal, the form is kept in localStorage under `pos.recipe-draft.v1`. It is kept per signed-in actor and per recipe ('new' for Resep baru), and sign-out wipes it.
  - The page says the form is kept and will be sent by itself. When the browser comes back online, it saves again. The save is the same request, so pos-api checks every rule again.
  - Opening the same form later restores what was kept, with a notice. Saving drops it, and so does Batal.

## Definition of Done

- [test] `purchase-received.e2e-spec.ts`:
  - 5 kg at Rp15.000 is 5.000 gram at Rp15, total Rp75.000, with the line snapshot `kg` × 1000;
  - a pcs product per kg answers 422;
  - unit plus measure answers 422.
- [test] `pembelian/-received.test.ts`:
  - measure units are added for gram and ml only;
  - the default buy unit is the largest measure;
  - `lineBody` sends `measure`.
- [test] `resep/-recipe.test.ts`:
  - `productCostHint` names no second amount;
  - `offersPriceRaise` only above the current price;
  - the mode names;
  - the zero-stock confirm text.
- [test] `resep/-kept-draft.test.ts`:
  - keep, restore and drop per recipe;
  - scoped per actor;
  - no storage and broken data.
- [qa] Browser, dev build, seeded store, 360 px:
  - buying 2 kg of a gram ingredient at Rp15.000 shows "= 2000 gram. Rp15 per gram" and saves `kg|1000|2|15000|2000|15`;
  - "Nolkan stok produk dan nyalakan" on a product with 57 in stock shows the confirm, approves the stock count, and turns the switch on ("Jual langsung dari bahan");
  - a recipe saved offline shows the notice with no error dialog, is kept in localStorage, and is saved by itself when the signal returns.
- [cmd] lint, typecheck, pos-api purchase e2e, pos-web vitest, build.
