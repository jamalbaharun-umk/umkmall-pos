# V3-09: "Hasil promosi" report (design 69)

Refs: UMK-1924. Design 69 (persona-approved, VERDICT-67-70-R2).

## Goal

The owner picks a promotion (a voucher, or own dates) and sees, on one scrolling page, the store's revenue without
tax, orders, average spend and customers during the promotion against a window of the same length before it, the
vouchers used meanwhile and the voucher discount given, with a PDF. Figures are `goal_outcome`'s and
`voucher_report`'s, so the screen, the PDF and the agent's tools say the same numbers.

## Definition of Done

- [test] `GET /promo-results/promos` (`reports.view`) lists the store's live vouchers, running first, with status
  running, ended or upcoming.
- [test] `GET /promo-results?from&to&shift` compares the promotion with the same number of days right before it
  (`previous`) or on the same weekdays whole weeks earlier (`week`); a running promotion is cut at today and so is
  its comparison; no sale before means `comparable: false` and no percent; a promotion not yet started answers 422.
- [test] Customers are people (new, returning), orders without a customer are counted apart and never added to them.
- [test] Another store sees none of the figures or promotions; a cashier without `reports.view` gets 403.
- [test] `GET /promo-results/pdf` answers a PDF named "Sebelum promo" and "Selama promo".
- [test] pos-web pure helpers: search, default promotion, period names, headline (never "untung"), percents, bars
  from zero, customer note, own-date check.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
- [qa] Phone: bar labels "Sebelum" and "Selama" never cut; down and running states keep all four figures and both
  bars. Desktop: two columns, the "Sebelum promo" range shown.

## Files

- pos-api: new module `src/promo-results/` (reuses `InsightsService`, now exported); goal_outcome's messages say
  "periode selama" instead of "periode sesudah".
- pos-web: `routes/laporan/hasil-promosi.tsx`, `-hasil-promosi.ts`, `-api.ts` (`loadPromoResults`), PDF path and
  the `shift` query key, report tabs, `nav.ts`, `guides.ts`.

## Not in scope

UMKMall goals are not POS records, so the picker lists vouchers; any other promotion is read by its own dates.
