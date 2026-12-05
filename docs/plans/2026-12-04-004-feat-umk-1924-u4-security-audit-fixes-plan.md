---
title: Security audit 2026-12-04, fixes batch 1 (sessions, cost visibility, agent recipe)
date: 2026-12-04
unit: U4
status: in progress
---

# Security audit fixes, batch 1

## Goal

Close the confirmed findings of the 2026-12-04 security audit (Cloudflare security-audit method; report published to
the owner as an artifact) that touch sessions, access and data a role may see, plus the source fix for one finding
that waits on a UMKMall fact. Each fix keeps the shipped flows working and adds a regression test proven revert-red.

Findings closed here:

1. `pos-web:pin-sign-in-keeps-owner-native-session` (medium): a cashier PIN sign-in on a browser where the owner was
   signed in left the owner's UMKMall refresh credential (`pos_umkmall`, 30 days) and `pos_me` in place; `api()`
   refreshed any non-cashier, non-helper cookie into an owner session.
2. `pos-web:keluar-sign-out-without-origin-check` (low): another site's form could sign a till out.
3. `pos-api/stock/product-stock-unit-cost-without-cost-permission` (low): `GET /stock/products/:id` answered batch
   unit cost to roles the catalog hides cost from.
4. `pos-api/recipes/agent-recipe-on-existing-product` (low): an agent session could write a recipe on an existing
   product by calling `POST /recipes` directly, around `create_recipe`'s draft rule.
5. `pos-api/auth/umkmall-refresh-parked-check-trusts-caller-sid` (needs validation at UMKMall; fixed here anyway):
   the refresh checked handover parking against the caller's sid without checking UMKMall refreshed that session.

## Definition of Done

- [test] A cashier PIN sign-in ends the owner's native session, drops `pos_umkmall` and `pos_me`, keeps `pos_device`
  (`lib/session.server.test.ts`).
- [test] `api()` refreshes only an owner token; an edited, helper or agent cookie is signed out with no refresh
  (`lib/api.server.test.ts`).
- [test] Every server POST route checks `sameOriginRequest()` (`form-post-origin.guard.test.ts`; revert-red on
  `/keluar`).
- [test] A default Kasir gets no `unitCost` from `GET /stock/products/:id`; a `purchasing.manage` holder still does
  (`test/stock.e2e-spec.ts`).
- [test] An agent session's direct `POST /recipes` for an owner-made product answers 403 and writes nothing; the
  `create_recipe` new-product flow still works (`test/agent-recipe.e2e-spec.ts`).
- [test] `POST /auth/umkmall/refresh` answers 401 when UMKMall's answered `session.id` is not the sid sent
  (`test/otp-sign-in.e2e-spec.ts`).
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Files

- `apps/pos-web/src/lib/session.server.ts` (`storeTillSession`), `routes/staf/-api.ts` (PIN sign-in uses it),
  `lib/api.server.ts` (owner-only refresh), `routes/keluar.ts`, `routes/masuk/dev.ts` (origin check),
  `routes/catalog/products/$id/index.tsx` and `routes/catalog/-api.ts` (cost column only when answered).
- `apps/pos-api/src/staff/cost-visibility.ts` (shared `seesProductCost`), `catalog/catalog.controller.ts`,
  `stock/stock.controller.ts`, `stock/stock.service.ts` (tenant filter on the out-of-stock name lookup),
  `recipes/recipes.service.ts`, `auth/auth.controller.ts`.

## Not in this batch

Hardening and wave-2 findings (OTP per-phone limit, MCP batch counting, security headers, PDF slot fairness,
pre-guard body parsing, merchant submit/sync races, owner token revocation, void PIN lock escalation) follow in later
batches; payment-api changes go in their own PR for an extra-careful review.
