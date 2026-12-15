# G4a/G4b Modal usaha: loan readiness, a cost calculator and the data-share consent rules

Units G4a and G4b of the growth plan (owner 2026-12-15, "lakukan semua poin"). Design 86 (persona round 2: 100%,
0 blockers). Refs: UMK-1924 U5.

## Goal

An owner who wants working capital gets ready for a bank, BPR, koperasi or syariah lender without Tokolio lending or
scoring: the documents to bring, the bank-ready Rapor usaha PDF, and a calculator that turns a lender's quoted rate
(flat or effective) or margin/ujrah into a total and a monthly instalment, compared with last month's profit. No
lender is connected yet, so the consent part only explains the rules a partner must accept.

## Rules

- **Owner only.** `GET /financing` answers 403 to anyone but the owner (session kind `owner`); the nav entry needs
  `payments.manage` (Pemilik only by default).
- **Never a credit score** (POJK 29/2024 makes scoring a licensed activity): the page shows the store's own recorded
  months and last whole month's profit from the Kesehatan usaha figures (`BusinessHealthService.financingFacts`), and
  never a grade, limit or "layak" word.
- **No partner, no sharing.** `LENDING_PARTNERS` is empty; the page shows the partner rules (no collection at the store,
  no contacts, no staff, no passing data on, a written reason on refusal, early payoff without a fee, no automatic
  deduction from QRIS or sales) and an example of the consent screen with no button. Sending data to a lender (G4c) is
  gated: licensed partner and an owner decision first.
- **Calculator** (`-calc.ts`, browser only, nothing stored): integer rupiah. Flat: cost = amount × rate × months / 1200,
  rounded. Effective: annuity, total of the rounded payments. Instalments round up to Rp100; the last one takes the
  remainder. The flat rate's effective equivalent is found by bisection and shown as "setara sekitar X%". Syariah:
  murabahah or ijarah multijasa, margin/ujrah entered as rupiah (no interest words). Rate 0 to 50; anything else is an
  error under the field.
- **Documents:** NIB, KTP, account, Rapor usaha; the ticks are kept on the device only (local storage), and the PDF
  downloads through the Kesehatan usaha route (12 whole months).

## Files

pos-api: `src/financing/financing.controller.ts` (module, route, `LENDING_PARTNERS`),
`business-health.service.ts` (`financingFacts`), `test/financing.e2e-spec.ts`. pos-web: `routes/modal-usaha/`
(`index.tsx`, `-api.ts`, `-calc.ts`, `-calc.test.ts`), `lib/use-download.ts` (moved out of Kesehatan usaha), nav line,
guide entry. README row and step 20c.

## Definition of Done

- [test] `-calc.test.ts`: rate parsing, flat cost, annuity cost, instalment rounding and remainder, flat to effective.
- [test] `financing.e2e-spec.ts`: empty store, a backdated sale counts one month and its profit, staff with
  `reports.view` and `payments.manage` gets 403.
- [cmd] pos-web `tsc`, `vite build`, `vitest`; pos-api `tsc`, eslint, guards and purge specs.
- [qa] Mac browser: open as owner, tick documents, download the PDF, try flat, effective and syariah; a cashier does
  not see the entry.

## Review follow-ups (PR 329 money review)

- Amounts below Rp100.000 (`MIN_AMOUNT`) give no estimate, so the last instalment can never be negative; amounts
  stop at Rp10 miliar (`MAX_RUPIAH`) so every product stays a safe integer; the flat rate is used in basis points.
- [test] `-calc.test.ts`: every term, small amounts and rates 0 to 50 give a positive last instalment that adds up.
