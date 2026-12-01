# Persona retest R7: tablet, reports, import, recipe words

Unit: U4 follow-up (persona retest R7, areas a6, a7, a8). Findings: `/mnt/project-files/qa/persona-r7/r7-a6-inventory.json`,
`r7-a7-recipes-expenses.json`, `r7-a8-reports.json`.

## Goal

A tablet owner can search and filter products, every report tab and period is reachable with a visible cue, the
dashboard never calls growth from nothing, a typo cannot open a shift with billions, a whole product list imports
with its dus, wholesale price and expiry, chart names are readable, and a first recipe asks only what it needs.

## Definition of Done

- [qa] R6-01: on Produk at 800x1280 the search box keeps its width and the stock filters stay inside the card (the
  toolbar follows the card's width with a container query, not the screen's).
- [qa] R8-01: the report tab row wraps from `sm`; on a phone it scrolls with a fade and a "Lihat lainnya" button
  (`ScrollCue`), also on the dashboard's period row (`lib/button-labels.test.ts` guard updated).
- [test] R8-02: the Transaksi tile shows no change and "Belum ada pembanding" when the stretch before had no
  transaction (`-dashboard/wording.test.ts`).
- [test] R8-03: an opening amount above Rp100.000.000 is refused with its own words; Rp100.000.000 opens
  (`test/shift-cash.e2e-spec.ts`); the till says it before sending and keeps the Rp10 jt tick.
- [test] a6-16: the import takes 2,000 rows and the optional columns Satuan lain, Isi, Harga satuan lain, Min grosir,
  Harga grosir and Kedaluwarsa; half a unit or tier, a bad date and an expiry without stock are row errors; the
  product is saved with its unit, tier and the opening batch's expiry (`catalog/import.spec.ts`,
  `test/product-import.e2e-spec.ts`); the preview shows them (`-import.test.ts`).
- [test] a8-13: a horizontal chart whose names would be cut labels its bars by rank and lists the full names under
  it (`lib/chart-names.test.ts`), on the dashboard's Terlaris and the report visuals.
- [test] a7-14 / R7 P0692, P0906: base recipes, the note, waste and labour sit under "Pengaturan lanjutan"; plainer
  words ("Dipakai berapa", "Sekali masak jadi berapa?", "Modal 1 porsi", "Kurangi stok bahan setiap terjual")
  (`resep/-recipe.test.ts`).
- [qa] R6-02: the stock-count chart says "Hitungan terakhir" and which bar colour is which.
- [qa] The import preview and the purchase detail lines are cards on a phone.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Not in this part

- Reading .xlsx in the browser (owner deferred).
- R7-01 (monthly cost on Untung rugi Hari ini) and R7-02 (kg/liter toggle in the ingredient price dialog).
