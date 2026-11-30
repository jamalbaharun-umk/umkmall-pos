# U1 fix: phone walk fixes (designs 48-66 at 360x640)

Refs: UMK-1924 U1. Found by walking the designs 48-66 flows at 360x640 on seeded warung data (purchases, a stock
count, kasbon, variants, recipe items) as a low-literacy owner would.

## Goal

Fix the screen and copy defects the walk found. No money logic changes.

1. "Modal belum diisi": the dashboard tile counted 3 while the product list chip counted 29. The tile counted only
   active stocked products; the chip counted ingredients too, whose cost comes from purchases. Both now count every
   non-deleted product that is not an ingredient and has cost 0, and the tile uses the chip's words.
2. Piutang detail: an overdue receivable shows "Terlambat N hari" next to its status (the list already did), and
   its item table becomes a phone list below `md`.
3. Kasir pay sheet: an amount error ("Uang diterima …") shows under the field instead of behind the sticky footer;
   other errors scroll into view. The "Pilih pelanggan untuk kasbon." hint is a hint, not a red error, before the
   cashier has done anything wrong.
4. Variant picker: a sold-out option says "Habis" in words, not by colour alone.

Calls on the walk's list (coordinator, 2026-11-30, following the designs while the owner sleeps):

5. Pembelian (design 61): "Cara bayar ke pemasok" is a pick-list (Tunai, Transfer, QRIS toko, EDC, Lainnya with the
   words typed; pos-api still stores the text, a saved text outside the list reopens as Lainnya). "Tambah barang"
   sits below the last line, next to the total.
6. Report cards: one fact per line, label left, so "Untung setelah biaya toko" stays on one line at 360 px. The words
   themselves are the build thread's (L8-01).
7. Laporan: CSV, PDF and Cetak are one "Unduh" menu next to "Tampilkan", so a phone reaches the data after two buttons.
8. Kasir: with cash and "Uang diterima" empty, the button reads "Bayar uang pas" and records the exact amount, so a
   3-item cash sale is 5 taps (3 items, Bayar Rp…, Bayar uang pas). A typed amount still has to cover the total.
9. Piutang: a standing payment row says "Tercatat" (not "Aktif"); the receivable keeps "Belum lunas"/"Lunas"; method
   names are shown as saved ("Tunai").

## Definition of Done

- [test] `recipes.e2e-spec.ts`: `noCost` and `costMissingCount` leave ingredients out and agree (revert-red once).
- [cmd] `npm run lint && npm run typecheck && PGTEST_DB=pos_eb npm test && npm run build`.
- [test] `-validate.test.ts` (method pick-list), `-pay-step.test.ts` ("Bayar uang pas"), `-correction.test.ts`.
- [qa] 360x640: pembelian form, Unduh menu, report card with a long name, 5-tap cash sale, piutang detail with an overdue receivable, pay sheet with a short cash amount, variant picker with a
  sold-out size; 1280 still shows the tables.

## Files

- `apps/pos-api/src/catalog/catalog.service.ts`, `apps/pos-api/src/summaries/summaries.service.ts`,
  `apps/pos-api/test/recipes.e2e-spec.ts`
- `apps/pos-web/src/routes/ringkasan/-panels.tsx`, `routes/piutang/$id.tsx`, `routes/piutang/-correction*.ts(x)`,
  `routes/kasir/index.tsx`, `routes/kasir/-variant-picker.tsx`, `routes/kasir/-pay-step.ts`,
  `routes/pembelian/-order-form.tsx`, `routes/pembelian/-validate.ts`, `routes/laporan/$jenis.tsx`
