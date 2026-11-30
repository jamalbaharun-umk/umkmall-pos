---
title: "feat: per-cashier cash difference on Laporan kasir, stock-in warning for recipe-sold products, owner code dialog at small heights"
type: feat
status: done
date: 2026-11-30
unit: U1
issues: UMK-2159, UMK-2160 (design 58), UMK-2162 (stock-in nit), UMK-2121 (dialog check)
---

# Laporan kasir per cashier, stock-in warning, owner code dialog fit

Three small follow-ups from the persona designs and the PR 150/151/152 reviews.

## Goal

1. **Laporan kasir (design 58).** The owner sees at a glance whose drawer was short: a summary above the table
   with the range's total cash difference and one line per cashier (name, shift count, difference in words:
   "Pas", "Kurang RpX", "Lebih RpX", never colour alone). Tapping a cashier shows only their shifts; tapping
   again shows all. On a phone the table rows become cards (cashier, opened at, difference, revenue,
   transactions, the other columns under "Rincian").
2. **Stock-in warning (UMK-2162 review nit).** A purchase line for a product whose recipe deducts its
   ingredients on sale warns that the bought stock is not used when it sells, and says what to do (buy the
   ingredients, or turn off "Potong bahan saat terjual"). A warning, not a block: some stores do keep a stock of
   the finished item.
3. **Owner WhatsApp code dialog (UMK-2121, PR 151).** Checked at 360x640 and 640x360: the code step's buttons
   were cut off at 640x360. The code step drops the intro (the "Kode N digit dikirim ke …" line replaces it) and
   the number does not wrap.

## Decisions

- Group by `cashierId` (the shift's `actor_id`), not by name: two staff can share a name over time. The shifts
  report answers it (new field; no migration).
- The summary covers the rows shown; when the report is truncated it says so.
- Shifts not counted yet (no counted cash) add to the shift count and say "N belum dihitung", never to the
  difference.
- Solo mode (no cashier column) shows no summary.

## Definition of Done

- [test] `cashierSummary` groups by id, falls back to the name, sums only counted shifts, sorts the worst first.
- [test] `trackRecipeSold` adds and removes a line's product as it is picked.
- [test] `GET /reports/shifts` rows carry `cashierId` (reports e2e).
- [qa] Laporan kasir at 360 and 1280: summary, tap filter, phone cards, desktop table, no horizontal scroll.
- [qa] Pembelian baru: "Nasi telur" (deducts) shows the warning, switching the line to "Telur" hides it, 360 and 1280.
- [qa] Owner code dialog at 360x640, 640x360 and 320x568: both steps fit, buttons inside the dialog.
- [cmd] `npm run lint && npm run typecheck && PGTEST_DB=pos_eb npm test && npm run build`.

## Files

- `apps/pos-api/src/reports/reports.service.ts`, `test/reports.e2e-spec.ts`
- `apps/pos-web/src/routes/laporan/-reports.ts` (+ test), `$jenis.tsx`
- `apps/pos-web/src/lib/product-search.ts` (+ test), `routes/pembelian/-api.ts`, `-order-form.tsx`
- `apps/pos-web/src/components/owner-code-dialog.tsx`
