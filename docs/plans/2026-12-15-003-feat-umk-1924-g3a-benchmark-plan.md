# G3a Bandingkan tokoku: an opt-in comparison with stores of the same kind

Unit G3a of the growth plan (owner 2026-12-15, "lakukan semua poin"). Design 85 (persona round 2: 100%, 0
blockers). Refs: UMK-1924 U5.

## Goal

An owner sees where the store sits among stores of the same business type nearby, in sentences and a position on a
bar, and gives the store's own ratios in return. Nothing is shared without the owner's consent; leaving deletes it.

## Rules

- **Consent:** only the owner (session kind `owner`) joins or leaves; joining needs the store profile's business type.
  Region = province (picked from 38), city and kecamatan (typed; normalised: lower case, "Kab." = "kabupaten", "Kec."
  dropped). Audit events `benchmark_join`, `benchmark_leave`.
- **Figures:** every night (`POS_BENCHMARK_INTERVAL_SECONDS`, 3600; members not looked at for 20 hours, 50 a run) the
  store's last 3 whole months: sales growth against the 3 before (net of tax), profit from selling as % of net sales,
  average basket, days of stock at the period's cost of goods, QRIS share of receipts (static QRIS and gateway QRIS),
  busiest 2-hour window. Receipts only (`FINAL_SALE_STATUSES`). Needs 90 days since the first sale.
- **Cells:** same business type, kecamatan; fewer than 10 stores (the store included) widens to the city, then the
  province; still fewer: "thin", nothing shown. Answers carry counts, medians (not for the basket: ratios only) and
  the store's own values, never another store's row or id.
- **Before joining:** `GET /benchmark/peers` tells how many stores already compare there, only when the count reaches
  the minimum.
- **Leave:** deletes `benchmark_members` and `benchmark_snapshots` rows in one transaction.

## Data

Migration `0103_bandingkan_tokoku`: `benchmark_members` (consent, region, `checked_at`), `benchmark_snapshots`
(ratios). RLS, tenant FK, purge seed added.

## Screens

`/bandingkan` (nav Laporan, **Bandingkan tokoku**, `reports.view`, guide entry): join card with what is and is never
shared, waiting, young ("Catat penjualan N minggu lagi"), thin, results with bars, busy hours, **Berhenti ikut** with
a confirm. Loading and error states from the route.

## Definition of Done

- [test] `benchmark/rules.spec.ts`: region names, median, mode, position, busy hours, periods.
- [test] `test/benchmark.e2e-spec.ts`: profile needed, join + audit, young, nightly ratios, thin, ready with 10 stores
  (no peer id in the answer, no basket median), city fallback, peers count hidden below 10, leave deletes both rows,
  owner-only join/leave, report permission to read, 422, store isolation. Revert-red: minimum lowered to 1 makes the
  thin test fail.
- [test] pos-web `-benchmark.test.ts`: sentences, the turned stock bar, area words.
- [cmd] lint, typecheck, tests, build.
- [qa] Mac browser QA on a copy database.

## Not in this unit

Design 85's "Harga rata-rata per kategori" and "Laku di sekitar" cards: categories and product names are free text
per store, so an honest average needs a shared product catalogue first. Dashboard notice of new results. G3b brand
insight stays gated.

## Review follow-ups (PR 328 review)

- **Owners, not stores:** `tenants.user_id` is unique, so one owner account holds one store and the count of stores is
  the count of owners; no change needed.
- **Join and leave differencing:** a cell needs at least 10 OTHER stores (the asking store left out), and the shown
  position is rounded (`roundedPosition`: place to the nearest 10, counts below and above to the nearest tenth of the
  others). Screens say "sekitar"; the promise list says the position is rounded.
- **Business type changed:** the status read recomputes the store's figures at once when the snapshot's type differs
  from Profil toko.
- [test] `rules.spec.ts` rounding; `benchmark.e2e-spec.ts`: 9 others stay thin, 10 show; a changed type recomputes.
  Both proven by revert-red.
