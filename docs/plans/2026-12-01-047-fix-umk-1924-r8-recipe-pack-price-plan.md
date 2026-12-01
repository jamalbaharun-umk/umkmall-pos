---
title: "fix: ingredient price typed as bought, new ingredient from the recipe, R8 polish"
type: fix
status: done
date: 2026-12-01
unit: U4
---

# Ingredient price as it is bought (R8)

## Goal

These findings come from the R8 persona round (`r8-others.json`, personas P0692, P0708 and P0906):

- **Major (a7):** "Ubah harga" on a recipe asked for the package size in grams only, and "Isi kemasan" started at 1. So Rp15.000 for 1 kg was saved as Rp15.000 per gram.
- **Minor (a7):** the ingredient list in the recipe form had no way to add a new ingredient.
- **Polish:**
  - r8-o-08: the till's category tabs were 42 px tall;
  - r8-o-09: at 800 px the "Cara bayar" legend in Riwayat cut method names, and the 7-day chart skipped days;
  - r8-o-06: receipt buttons seemed dead on slow 3G.

## Rulings

- **Package size in a unit the owner picks.** A gram ingredient offers kg, ons and gram (kg first). An ml ingredient offers liter and ml. Any other unit offers only its own unit: a counted ingredient (butir, pcs, pak, bungkus) is priced per piece from the package it comes in, with the size typed as a whole count (Coordinator, 1 Dec 2026). The new-ingredient dialog offers gram, ml, butir, pcs, pak, bungkus, lembar and ikat.
- **Decimals.** "0,5" kg is accepted. pos-api still stores whole base units (`perQty`), so a size must come to at least 1 gram or 1 ml.
- **No default size.** The size starts empty, and a price without a size is refused ("Isi kemasan wajib diisi"). A saved price opens in the largest unit that divides it.
- **Live check.** "= Rp15 per gram" appears under the fields as they are typed. A price under Rp1 per gram shows its decimals. This is display only: the stored amounts are integers, and pos-api computes every cost.
- **New ingredient from the recipe.** Under each ingredient picker there is a "Tambah bahan baru" button. It asks for a name, the unit used in the recipe, and an optional package price.
  - The ingredient is created as type `ingredient` with a hidden selling price equal to its cost (at least Rp1), as the product form does.
  - The package price is saved as the exact manual cost (Rp15.000 per 1.000 gram).
  - The new ingredient is picked on the row that opened the dialog.
  - The dialog sits outside the recipe form, so its submit never submits the recipe.
- **r8-o-08:** `SCROLL_TABS` holds every trigger to `min-h-11`, which covers the till's category tabs and the other scrolling tab rows.
- **r8-o-09:** the summary panels put two charts side by side only from `xl`. At 800 px each chart takes the full row, so all 7 days and full method names show.
- **r8-o-06: no change.** Since R7-a2-04, "Kirim struk WhatsApp" is a plain wa.me link before hydration. On a production build, with the network throttled to 400 ms latency and 50 KB/s, the button showed at 633 ms and the first tap opened wa.me.

## Definition of Done

- [test] `resep/-pack.test.ts`:
  - kg/ons/liter units;
  - Rp15.000 for 1 kg → `{ cost: 15000, perQty: 1000 }` and "= Rp15 per gram";
  - half a kilo, and decimals under Rp1;
  - an empty size is refused;
  - a saved size reads in its best unit;
  - a new ingredient needs a name and a unit.
- [test] Counted ingredients: 30 butir for Rp60.000 → "= Rp2.000 per butir", 40 bungkus for Rp110.000 → "= Rp2.750 per bungkus", half a butir refused.
- [test] `lib/scroll-row.test.ts`: tab triggers carry `min-h-11`.
- [qa] Browser, dev build and seeded store:
  - the new-ingredient dialog at 360 px: Rp15.000 for 1 kg shows "= Rp15 per gram", is saved as Rp15.000 per 1.000 gram in `ingredient_costs`, and is picked on the row;
  - on the recipe detail at 800 px, "Atur harga" starts with an empty size and refuses it; 0,5 kg for Rp18.000 shows "= Rp36 per gram", and the line reads "Rp18.000 per 500 gram (harga manual)";
  - till tabs are 44 px high at 360 px;
  - Riwayat at 800 px shows all 7 days and full method names.
- [cmd] lint, typecheck, pos-web vitest, build.
