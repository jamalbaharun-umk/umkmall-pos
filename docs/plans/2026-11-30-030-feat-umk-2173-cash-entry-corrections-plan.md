# UMK-2173 Koreksi uang laci dan setoran yang salah (feature 62)

Refs: UMK-1924, UMK-2173.

## Goal

A drawer entry (Kas laci) or a collector deposit typed wrong can be undone without deleting it, and the shift detail
shows each entry's reason instead of "Kas lain".

- An entry of a still open shift is cancelled: a reversing line (`cash_correction`) in that same shift.
- An entry of a closed shift is corrected to the right amount: the difference lands in the store cash today; the closed
  shift keeps the figures it closed with. Cancelling it answers 409 `SHIFT_CLOSED` and the error dialog offers Koreksi.
- Above Rp100.000 (the amount cancelled or the difference corrected) the owner's PIN approves (`VoidPins.verifyOwner`;
  the owner may type their own). Reason pick-list with "Lainnya" + required note.
- One correction per entry (`pos.cash_corrections`, unique per target), idempotent per `Idempotency-Key`, audited
  (`cash_correction`) in the same transaction. Store cash never negative, a drawer never pays out more than it holds,
  an agent session never acts.

## Definition of Done

- [test] cancel in an open shift writes a reversing line, keeps the entry, writes the audit row
- [test] closed shift: cancel 409 `SHIFT_CLOSED`; correct lands in store cash, the closed shift's totals unchanged
- [test] owner PIN required above Rp100.000, refused when missing or wrong (revert-red proven once)
- [test] cross-tenant 404 for read, cancel, correct (entries and deposits); agent 403; idempotent replay
- [test] collector deposit: cancel returns the cash to the collector; correction within what they hold
- [test] store cash never negative; drawer never below zero
- [test] web helpers: row action, labels, PIN threshold, form checks, error wording
- [test] purge seed covers `cash_corrections`
- [cmd] `npm run lint -w pos-api`, `tsc --noEmit` in both apps, pos-web vitest, relevant jest suites
- [manual] Kas laci, Kas toko and the shift detail on phone and desktop width (not run in this unit)

## Files

- `apps/pos-api/src/db/schema/cash-corrections.ts`, migration `0069_cash_corrections`
- `apps/pos-api/src/cash-corrections/` (service, controller + module, read marks)
- reads: `shifts.service.ts` (`correction`, `correctionOf` per ledger row), `store-cash.controller.ts` (`action`)
- outstanding counts a corrected deposit at its corrected amount: `store-cash-deposits.service.ts`,
  `store-cash-ledger.ts`, `receivables-report.service.ts`
- web: `routes/kasir/-cash-correction*.ts(x)`, `kas-laci.tsx`, `shift/$id.tsx`, `kas-toko/index.tsx`, log labels
