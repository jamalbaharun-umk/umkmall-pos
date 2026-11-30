# Final persona round: stock, recipes and expenses (part 1)

Unit: U4 follow-up (final persona round, areas a6 and a7). Findings: `/mnt/project-files/qa/persona-final/F-open-a6-a7-a8.md`.
a8 (reports, dashboard) belongs to another engineer and is not touched here.

## Goal

Fix the blocking and major a6/a7 findings that need no new table, plus the plain-word and layout minors around them.
The offline expense queue (F7-07), photos, extra expense categories and the stock-out reasons follow in later parts.

## Definition of Done

- [test] F7-01: a market-shopping category `belanja_bahan` ("Belanja pasar/bahan") is listed first, counts as an expense in
  Untung rugi and in the top expenses; a supplier payment still does not (`test/expenses.e2e-spec.ts`).
- [test] F7-01: the expense form explains where each of the two shopping categories lands (`-category-hint.test.ts`).
- [test] F7-04/F7-05: a recipe line answers the ingredient's stock in its own unit (null for a non-stocked item) and the
  price of its largest pack unit at the line's unit cost (`test/recipe-deduct.e2e-spec.ts`, `-recipe.test.ts`).
- [test] F6-03: a product's batches answer `daysLeft` on the store's day, null without a date (`test/stock-expiry.e2e-spec.ts`).
- [qa] F6-03: the Batch stok tab shows a Kedaluwarsa column with a badge from 30 days before.
- [qa] F7-03: the recipe header buttons wrap in an action row; below `xl` the ingredient list replaces the table (800 px).
- [qa] F6-01/F6-02: product search filters while typing (300 ms, history replaced) and sits above the summary on a phone.
- [test] F6-05/a6-11: a refused product form names the first wrong field and focuses it (`lib/field-focus.test.ts`);
  business refusals (400/409/422) show no technical code.
- [qa] F7-02/L7-01: turning on stock deduction for a product that has its own stock says how much and links to Hitung stok.
- [qa] F7-06: the deduction switch cannot be pressed before hydration.
- [qa] a6-09, a7-14, a7-15: "Stok opname" reads "Hitung stok"; recipe words are plain (sekali masak, untung, terbuang,
  resep dasar, modal lengkap); the suggested-price button says what it does.
- [qa] F6-04, L6-03, L6-04, L6-06: variant rows label their stock and show a chevron; the create toast counts variants.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Files

- pos-api: `db/schema/expenses.ts`, `recipes/recipes.service.ts`, `recipes/recipes.controller.ts`, `stock/stock.service.ts`,
  `production/production.service.ts`, `agent/tools.ts` (one message), tests named above.
- pos-web: `routes/pengeluaran/`, `routes/resep/`, `routes/catalog/products/`, `routes/stok-opname/`, `components/page.tsx`,
  `components/feedback-host.tsx`, `lib/field-focus.ts`, `lib/expiry.ts`, `lib/use-hydrated.ts`, `nav.ts`, `guides.ts`, and the
  copy-only files that named "Stok opname".

## Not in this part

- The "Stok opname" words in Untung rugi and the summary panels (a8 owner).
- An opening-stock cost is not used as a recipe ingredient's cost (only purchases, then a manual cost): unchanged.
