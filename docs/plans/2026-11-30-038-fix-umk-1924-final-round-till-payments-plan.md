# Final persona round: till and payments (a2, a3)

Unit: U4 follow-up (final persona round, areas a2 and a3, plus two a1 till items). Findings:
`/mnt/project-files/qa/persona-final/F-open-a2-a3.md`, `F-open-a1-a9.md` (F1-01, L1-05, a1-03).

## Goal

A cashier rings up, takes the money and finds a past sale without guessing: 44 px targets, one result card for
every way to pay, plain words for void and refund, and an owner who can switch on online payment alone.

## Definition of Done

- [test] F2-02: a held cart keeps its voucher code and gives it back when opened (`test/holds.e2e-spec.ts`).
- [test] a3-05: the waiting list rows carry `firstItem`, `lineCount`, `memberName` and the method
  (`test/pg-cashier-flow.e2e-spec.ts`, `-online.test.ts`).
- [test] a2-12: `GET /sales?q=` finds a receipt by its exact number (with or without "#") or part of the customer name,
  `_` and `%` taken literally, store B sees nothing of store A, 61 characters is 422 (`test/sales-search.e2e-spec.ts`).
- [test] a3-03: debit asks for the EDC approval first; its button is "Sudah disetujui EDC" (`-pay-step.test.ts`).
- [test] a3-14: hold numbers read "Menunggu M3" and "Tahan T3"; a paid sale reads "Struk #7 (tadi M3)"
  (`-online.test.ts`, `-holds-helpers.test.ts`, `describe-error.test.ts`).
- [test] F3-01, a3-12, a3-07, a2-13: owner-aware refund label, admins without a PIN named, three setup steps and their
  wait, unknown barcode says who adds it (`sale-status.test.ts`, `-void-helpers.test.ts`, `online-payments.test.ts`,
  `barcode-scan.test.ts`).
- [qa] 360 x 640: stepper "- 1 +" at 44 px with the trash apart (L2-03); quick-cash chips in one sliding row (L2-04);
  the pay row no longer covers the keypad (F1-01, L1-05); the result card has no toast over it (L2-07, L3-02); Cetak
  struk opens the print dialog at once (a2-11).
- [qa] 800 px: history search, Hari ini/Kemarin chips, stat cards not cut (a2-12, F2-03); sale lines stacked on a
  phone (F2-04).
- [test] a3-07: the WhatsApp help link comes only from pos-web's `POS_HELP_WHATSAPP` setting and is hidden when it is
  empty or not a number (`online-payments.test.ts`).
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Files

- pos-api: `holds/holds.controller.ts`, `sales/sales.schemas.ts`, `sales/sales.service.ts`, the tests above.
- pos-web: `routes/kasir/` (index, line fields, online pay, holds, void dialog and helpers, approver fields, since
  notices, history, receipt, pay step, unpriced reminder), `routes/metode-pembayaran/`, `routes/pengaturan/`
  (Pembayaran Online, tab search), `routes/pelanggan/-ui.tsx` (`onCreated`), `routes/perlu-ditinjau/`, `lib/`
  (feedback, sale status, online payments, barcode scan, describe error).

## Not in this part

- a2-09 "Minta persetujuan": coordinator ruling 2026-11-30: the existing rule stands (a cashier without the discount
  permission asks an admin or the owner at the till; above 30% combined is approved by another admin's or the owner's
  PIN). A request sent to the owner's phone is deferred: no notification channel exists yet.
- a3-13 offline sales queue: a sale changes stock and money under locks, so a queued sale needs its own design. This
  part only replaces "muat ulang halaman" with plain words.
- a3-10 booking a void to the original shift: the 2026-11-24 ruling books it to the shift open at void time; the dialog
  now says so.
- a3-03 approval-code field: optional in the finding; it needs a column and receipt line, left for later.
