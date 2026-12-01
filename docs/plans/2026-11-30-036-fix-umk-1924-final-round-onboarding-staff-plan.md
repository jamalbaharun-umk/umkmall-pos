# Final persona round: onboarding and staff

Unit: U4 follow-up (final persona round, areas a1 and a9). Findings: `/mnt/project-files/qa/persona-final/F-open-a1-a9.md`.
Reports, cash and kasbon (a8) and stock, recipes, expenses and the till (a6, a7, a2) belong to other engineers; the till
gets two copy and default changes only (opening cash, cashier sign-in screen).

## Goal

A day-one owner can sell the first product they add, a solo owner who paired a phone can sell on it, and the staff,
voucher, report and agent paths no longer end in a dead end or a misleading answer.

## Definition of Done

- [test] F1-02: a new goods product saved with Stok awal empty is created as `non_stock` (sellable, like the CSV import's
  empty stock); a typed number, 0 included, keeps it counted (`catalog/products/-helpers.test.ts`).
- [qa] F1-03 / a1-10: "Harga modal" is not starred and says "Boleh kosong dulu"; the stock field says what empty means.
- [qa] F1-04: a paired phone of a store without staff says "HP ini sudah terpasang" with a primary "Masuk sebagai
  pemilik"; the owner's Perangkat kasir page and the solo-mode card in the menu link to "Tambah staf".
- [qa] F1-05: the Perangkat kasir page says which phone does what, in two numbered steps.
- [qa] F9-01 / a9-15: after adding staff, the toast and a note on the staff list say the next step, "Pasang HP kasir".
- [test] F9-04 / a9-13: a voucher starts today and ends 30 days later (Jakarta day); a blank quota is sent as the
  unlimited value and listed as "Tanpa batas" (`voucher/-defaults.test.ts`); the summary meter leaves unlimited ones out.
- [test] F9-02 / a9-02: every MCP tool refuses an unknown argument and names the arguments it takes
  (`test/agent.e2e-spec.ts`).
- [test] F9-03 / a9-03: the `record_sale` preview carries an Indonesian `summary`; a route's field error is named in the
  tool's refusal (`paymentMethodId: …`) (`test/agent.e2e-spec.ts`).
- [qa] F9-06 / a9-09 / a9-10 / L9-04: one no-access page (`Forbidden`) everywhere: same words, no "Coba lagi", a way back
  to the till or the dashboard; the Laporan hub and every report show it for an actor without `reports.view`; the log
  page too; no guide starts on it.
- [test] F9-05 / a9-12: the audit scrubber masks Indonesian mobile numbers and runs of 10+ digits, and keeps a short
  number in a device name (`audit/scrub.spec.ts`).
- [test] a9-06: a live device's name is unique per store (case-insensitive); the refusal keeps the pairing code; a revoked
  device frees its name (`test/device-pairing.e2e-spec.ts`).
- [test] a1-05: the store address may be left empty on the first save (`test/store.e2e-spec.ts`, `lib/validate.test.ts`).
- [test] F9-08 / a9-14: the store profile keeps an optional receipt footer (max 200, kept when left out, cleared when
  empty), printed as the receipt's last line instead of "Terima kasih" (`test/store.e2e-spec.ts`,
  `kasir/-store-header.test.ts`); the settings tab "Aplikasi" reads "Pajak dan umum".
- [test] F9-08 (part 2): the receipt paper width is 58 (default) or 80 mm, kept when left out (`test/store.e2e-spec.ts`,
  migration `0076_receipt_paper_width`); the receipt is laid out at that width in print (`kasir/-store-header.test.ts`).
- [qa] a1-07 / L1-04: the import preview shows Kategori, Modal and Stok.
- [qa] a1-13: `/panduan` opens Pengaturan, Panduan.
- [qa] F1-06: on Isi harga the count and "Mulai jualan" stay at the bottom of the screen.
- [qa] a1-16: the opening-cash screen says "Uang di laci sekarang (boleh 0)"; an owner may leave it empty for Rp0.
- [qa] F9-07 and staff wording: the staff form says what the PIN is for and asks for one PIN per person, explains roles,
  "Ketik PIN sekali lagi"; "Mengelola katalog" reads "Mengelola produk, kategori dan profil toko".
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Files

- pos-api: `agent/tools.ts`, `agent/loopback.ts`, `audit/scrub.ts`, `staff/devices.controller.ts`,
  `store/store.controller.ts`, `db/schema/store.ts`, migration `0075_receipt_footer`, tests named above,
  `test/support/staff.ts` (a second test device gets its own name).
- pos-web: `routes/catalog/products/`, `routes/kasir/masuk.tsx`, `routes/kasir/index.tsx` (opening copy),
  `routes/kasir/struk.$id.tsx` and `-store-header-lines.ts`, `routes/staf/`, `routes/voucher/`, `routes/pelanggan/-form.ts`
  and `-ui.tsx` (field defaults, hints), `routes/laporan/`, `routes/pengaturan/`, `routes/mulai/harga.tsx`,
  `routes/panduan.tsx`, `routes/ringkasan/-panels.tsx`, `components/page.tsx`, `components/shell.tsx`,
  `components/guide.tsx`, `lib/validate.ts`.

## Not in this part

- F1-01 / L1-05 (cash keypad row on 360x640) and a1-03's reminder card on the till: the till engineer's.
- Prefilling the business type from the template (a1-05): the applied template is not stored.
- F1-07 / a1-17 (production-build load on 3G): a measurement, not a change.
