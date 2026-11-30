# UMK-2149 gaps: every money field reads the same, money going out is confirmed (design 50)

Found by the gap audit of designs 48-66 (2026-11-30). Design 50 was built in PRs 136 and 140, but not everywhere.

## Goal

1. One reader for every rupiah field: the till's own `parseRupiah` (pay sheet, closing count, "Jumlah diambil",
   switch to cash, helper till) and the daily target take "20rb" / "1,5jt" like the rest, with a text keyboard and the
   "Terbaca: Rp…" line. The product form's unit and wholesale prices and "Uang awal di laci" show "Terbaca" too.
2. Money going out is shown large once more before it is saved ("Ya, ambil Rp20.000" / "Ubah jumlah", with what the
   drawer keeps). Above Rp10.000.000 the send button waits for a "Jumlahnya benar" tick. Screens: Kas laci "Ambil
   uang", Catat pengeluaran (from the drawer or outside it).

Out of scope here: the variant pages (variants thread) and the purchase form (PR 161), where design 50's line
already exists or is owned elsewhere.

## Definition of Done

- [test] `-money.test.ts`: `parseRupiah` reads "20rb" and "1,5jt", refuses "20xyz" and "1.5".
- [test] `-summary.test.ts`: the daily target reads "2jt" and refuses "1.5".
- [test] `lib/money-out.test.ts`: the extra tick only above Rp10.000.000.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
- [qa] 375 and 1280 px: Ambil uang 20rb with confirm, Pengeluaran Rp15.000.000 with the tick, Tutup shift "480rb".

## Files

`components/money-out-confirm.tsx`, `lib/money-out.ts`, `routes/kasir/-money.ts`, `routes/kasir/kas-laci.tsx`,
`routes/kasir/tutup.tsx`, `routes/kasir/index.tsx`, `routes/kasir/-online-pay.tsx`, `routes/kasir/-helper-till.tsx`,
`routes/pengeluaran/baru.tsx`, `routes/ringkasan/-summary.ts`, `routes/ringkasan/-target-form.tsx`,
`routes/catalog/products/-form.tsx`.
