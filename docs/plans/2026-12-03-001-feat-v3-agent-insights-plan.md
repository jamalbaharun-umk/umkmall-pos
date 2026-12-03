---
title: "feat: insights and vouchers for UMKMall V3 goals (goal outcome, alerts, promo candidates, business context, vouchers)"
type: feat
status: active
date: 2026-12-03
unit: V3 wave A
---

# Insights for UMKMall V3 goals

## Goal

PRD "PRD fitur internal POS untuk UMKMall V3" (https://claude.ai/artifact/2frpPDphMGRsPN4a4ETDAg), wave A, features
V3-01 to V3-05 and V3-07. New Teman AI (UMKMall V3) runs goals and assistants on top of the POS connection. Its goal report must
not read reach as orders, so it needs the store's real orders before and after a goal; its nudges need business
events; its Instagram content mission needs to know which products are worth promoting; its assessment should not ask
what the POS already knows. Its missions also hand out campaign vouchers and need to know whether they were used. This unit adds those reads
and one narrow write (a new voucher). No screen, no migration.

## What is built

One module, `src/insights/` (routes behind `reports.view`, each marked `@AgentRoute()`), and six agent tools that
call them over loopback:

| Route | Tool | What it answers |
|---|---|---|
| `GET /insights/goal-outcome` | `goal_outcome` | Two date windows (`beforeFrom..beforeTo`, `afterFrom..afterTo`, store days): orders, revenue without tax, average order, items sold, customers (named members), new and returning customers, all also per day, and the change of the per-day figures. Optional scope: `productIds` (up to 50) or `categoryId` (then orders = sales with a matching line, revenue = those lines net of line discounts), or `voucherCode`. Completed sales only, dated by `paid_at` (voided sales are left out of both windows). `unknowns` lists what the figures cannot know. |
| `GET /insights/alerts` | `business_alerts` | What needs the owner today: products out of stock and low, stock about to expire (7 days), recipe cost rises (UMK-2126 rule), kasbon past due, today's sales under the daily target, a till session left open from an earlier day, sales still awaiting payment. Kinds, counts and ids with product names; never a customer name or phone. |
| `GET /insights/promo-candidates` | `promo_candidates` | Active sellable products ranked for promotion over the last 30 days: margin, stock available, units sold this half against the previous half, has a photo; each with its reasons. Products sold at a loss, out of stock or without a price are left out. |
| `GET /insights/vouchers` | `voucher_report` | Per voucher in a window of store days: uses, discount given, revenue without tax of those sales, average order, uses still open. Completed sales only, by `paid_at`. |
| `POST /vouchers/agent` | `create_voucher` | A NEW voucher (V3-07, `vouchers.manage`, now in `pos.write`): percentage up to 30, or flat only with a minimum purchase and at most 30% of it; starts today or later, at most 92 days, kuota 1 to 10000. Preview first, idempotent. `PATCH`/`DELETE /vouchers/:id` and `POST /vouchers` stay closed to the agent. |
| `GET /insights/business-profile` | `business_context` (extended) | Best sellers (90 days), price range of active products, busiest hours (30 days), monthly revenue as a band, first sale date. The old keys of `business_context` stay as they were. |

V3-05: every tool's registry `suits` names the New Teman AI goal or tool it serves in V3's own words (Target Bisnis,
Rapor Goal, HPP, Catatan Keuangan, Konten Feed 9 Kotak, Caption writer, Upgrade Foto Produk, Balasan Siap Pakai).

## Rules kept

- Tenant from the session only; cross-tenant test per route (store B never sees store A's figures or ids).
- Integer rupiah; an average is rounded half up to whole rupiah; percents are one decimal.
- Every sales query filters status; insights count `completed` only and say so.
- The agent tool list, its registry and `docs/agent-integration.md` change together (the e2e test compares them);
  the agent route pin in `src/guards.spec.ts` gains the new routes.
- No customer name or phone in any answer; member counts only.

## Definition of Done

- [test] `test/insights.e2e-spec.ts`: goal outcome counts before and after, per-day change, product, category and
  voucher scopes, a voided sale left out, new versus returning customers, bad windows answer 422.
- [test] alerts: each kind appears when its condition holds and not otherwise; a cashier without `reports.view` gets 403.
- [test] promo candidates: a loss-making or out-of-stock product is left out; ranking prefers margin and stock.
- [test] business profile and the extended `business_context` answer the new keys; old keys unchanged.
- [test] cross-tenant: store B's calls answer only store B's data, and a product id of store A in `productIds` is
  ignored (counts zero), never echoed.
- [test] `test/agent.e2e-spec.ts` tool list and docs comparison includes the new tools; `src/guards.spec.ts` pin.
- [test] `create_voucher`: preview shows a sample discount and writes nothing; 31%, a flat voucher without a minimum
  or above 30% of it, 100 days and kuota 0 are refused; a start before today is refused on confirm; a retry answers
  the first voucher; a used code answers 409; the agent token gets 403 on `PATCH`/`DELETE /vouchers/:id` and
  `POST /vouchers`; a read-only consent cannot create. Revert-red: the 30% limit raised to 90 fails the test.
- [test] `voucher_report`: uses, discount and revenue of completed sales; a voided sale is left out and gives its use
  back; one code; a bad window answers 422; another store sees nothing.
- [cmd] lint, typecheck, test, build.

## Not done

- Pushing events to UMKMall (webhook): wave C, when V3's nudges exist. The alerts tool is pull only.
- Order source at the till (V3-08) and the "Hasil promosi" screen (V3-09): designs first.
