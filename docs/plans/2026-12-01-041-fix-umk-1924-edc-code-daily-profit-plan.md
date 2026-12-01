# EDC approval code and one day's profit (a3-03, a7-06)

Unit: U4 follow-up (final persona round). Findings a3-03 and a7-06 in
`/mnt/project-files/qa/persona-final/F-open-a6-a7-a8.md` and the a2/a3 list.

## Goal

- a3-03: a card sale can keep the approval code the EDC machine printed, so a disputed card payment can be matched
  with the bank's statement. The code is optional and shows on the receipt and in the sale's history.
- a7-06: on one day's report the owner reads the profit from selling first, and is told why a monthly cost paid
  that day (salary, rent, electricity) can make the day look like a loss.

## Rules

- `sales.edc_approval_code` (text, null). `POST /sales` takes `edcApprovalCode`: trimmed, letters and digits, 1 to 20,
  stored upper-cased. Any other method than a debit-kind method answers 422 on the field. Migration
  `0078_sale_edc_approval_code` (a nullable column; safe for a rolling deploy).
- `GET /sales/:id` and `GET /sales/:id/receipt` answer `edcApprovalCode`.
- pos-web: the EDC block of the pay step has "Kode persetujuan EDC (boleh kosong)". It is sent only with a debit
  method and only when filled. The receipt prints "Kode EDC", the history detail "Kode persetujuan EDC".
- Reports: `dailyCostNote(period, expenses)` gives the note for "Hari ini" when the day has store costs. Untung rugi
  then leads with "Untung dari jualan hari ini", then "Setelah biaya toko hari ini". Penjualan dan pengeluaran adds the
  note on a one-day view with costs.

## Definition of Done

- [test] `test/edc-approval-code.e2e-spec.ts`: a debit code is kept upper-cased in the detail and the receipt; no code
  gives null; a code on a cash sale is 422; a code with a space, a dash or 21 characters is 422.
- [test] `kasir/-pay-step.test.ts`: `edcCodeError`, `edcCodeToSend` (debit only, upper-cased, blank not sent).
- [test] `laporan/-reports.test.ts`: `dailyCostNote` only for today with costs.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Not in this part

- a3-13 offline sales queue: deferred by the owner (2026-12-01).
