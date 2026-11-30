# UMK-2166/2167/2168: kasbon down payment, credit limit with the owner's PIN, deleting a customer who owes (design 60)

Unit: U7 (members and credit sales). Design: feature 60 of the persona-approved phase-4 designs (revision after the
persona round, 4 of 7 had rejected the first draft). Owner proposals taken as written (coordinator 2026-11-30): the
default due date stays 14 days, changed per sale through a small "Ubah jatuh tempo" link.

## Goal

The kasbon tab says what the cashier is doing (summary first, "Bayar di muka", no "Uang pas"), a customer can have a
credit limit that only the owner's PIN (or the solo owner) can pass, and a customer who still owes cannot be deleted.

## Definition of Done

- [test] `members.credit_limit` (nullable rupiah) and `members.default_due_days` (1..365, default 14), set through
  `POST/PATCH /members`, 422 outside the range (`test/kasbon-limit.e2e-spec.ts`).
- [test] A kasbon that takes the customer past the limit answers 409 `credit_limit_exceeded` with `limit`, `owed`,
  `amount`, `maxAllowed`; a down payment that brings it within passes; checked under the customer's row lock.
- [test] With `ownerPin` the owner's PIN is checked before the sale's transaction (wrong 422, counted like every owner
  PIN); a passed limit writes `kasbon_limit_approval` to the audit log in the sale's transaction; the PIN never reaches
  the log or the idempotency fingerprint.
- [test] The solo owner passes the limit without a PIN.
- [test] `dueDays` sets one kasbon's due date; without it the customer's default; refused on a non-kasbon sale.
- [test] `DELETE /members/:id` answers 409 `member_has_debt` while the customer owes, 204 once paid.
- [test] `GET /members/:id/credit` (`sales.create`): owed, overdue days, limit, default due days; 404 for another store.
- [test] pos-web pure rules: debt warning wording, down payment equal to the total sends the cashier to Tunai,
  due days 1..365, "Ubah jumlah kasbon" down payment (`-kasbon.test.ts`); customer form body (`-form.test.ts`); audit
  label; `member_has_debt` dialog text.
- [qa] Browser, 375 and 1280: kasbon summary on top, debt warning, due days link, "Melewati batas utang" screen, wrong
  PIN on the field, right PIN saves with the toast; customer form fields; refused delete dialog with "Lihat utang".
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Files

- pos-api: `db/schema/members.ts` + migration `0068_member_credit_limit`, `receivables/credit-limit.ts` (new),
  `sales/sales.service.ts`, `sales/sales.schemas.ts`, `receivables/receivables.controller.ts` (due days),
  `members/members.controller.ts`, `void/void-pin.ts` (`verifyStoreOwner`), `audit/events.ts`.
- pos-web: `routes/kasir/index.tsx` (pay sheet), `-kasbon.ts`, `-kasbon-panel.tsx`, `-api.ts`;
  `routes/pelanggan/*` (fields, refused delete); `lib/describe-error.ts`; `routes/pengaturan/-log-helpers.ts`.

## Not in this unit

UMKMall's agent sends no `dueDays` or `ownerPin` (a kasbon past the limit is refused for an agent session).
