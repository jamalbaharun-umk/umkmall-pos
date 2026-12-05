---
title: Security audit 2026-12-04, batch 2 (pos-api and pos-web hardening)
date: 2026-12-05
unit: U4
status: done
---

# Security audit hardening, batch 2

## Goal

Close the confirmed low finding on payment methods and the hardening items of the 2026-12-04 audit that sit in
pos-api and pos-web. Batch 1 (sessions, cost visibility, agent recipe) is plan 2026-12-04-004; payment-api changes
follow in their own PR.

## Definition of Done

- [test] A payment method a sale, kasbon instalment or void return used keeps its kind (409); a rename and a kind
  change of an unused method still work; every change and delete writes `payment_method_update` /
  `payment_method_delete` (`test/payment-method-kind.e2e-spec.ts`).
- [test] A server-function sign-in or session swap (PIN, WhatsApp code, helper start and end) drops the offline
  `/kasir` copy (`lib/offline-shell.test.ts`, guard `sign-in-forgets-till.guard.test.ts`).
- [test] Every download route answers `cache-control: no-store` (guard `download-no-store.guard.test.ts`).
- [test] `GET /suppliers` and `GET /suppliers/:id` need `purchasing.manage` (`test/permission-sweep.e2e-spec.ts`).
- [test] pos-api sends nosniff, frame and referrer headers, no `x-powered-by`; the pre-guard parsers refuse a gzip body
  (415); an oversize body answers 413 (`test/http-hardening.e2e-spec.ts`).
- [test] pos-web answers every page, server function and route with CSP `frame-ancestors 'none'`, X-Frame-Options,
  nosniff, Referrer-Policy, Permissions-Policy and HSTS in production (`lib/security-headers.test.ts`; checked on a
  production build that the page hydrates with no CSP error).
- [test] A CSV cell with a comma or tab is quoted; a formula start after spaces is neutralised (`reports/csv.spec.ts`).
- [test] OTP requests and tries are limited per WhatsApp number however it is written (`test/otp-sign-in.e2e-spec.ts`).
- [test] `/mcp` counts each JSON-RPC batch message and refuses a batch over `MCP_MAX_BATCH` (413
  `batch_too_large`) (`test/agent.e2e-spec.ts`).
- [test] A cashier's "Keluar" ends the cashier session row at once (`test/staff.e2e-spec.ts`,
  `lib/session.server.test.ts`).
- [manual] Local Postgres binds to 127.0.0.1; CI's token is read-only.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Not in this batch

Payment-api (concurrent onboarding submit, sync throttle), owner token revocation, void PIN lock escalation, idempotency
keys bound to the actor, report statement timeouts: listed in the audit report as open items.

## Addendum: closed-shift Koreksi escalation (owner ruling 2026-12-05)

The owner asked for best practice on closed-shift cash corrections: escalate by amount with a separate approver.

- [test] A Koreksi whose difference is above Rp100.000 is approved only by the owner (`OWNER_APPROVAL_REQUIRED`, 422 on `approverId`), refused before any PIN is counted; exactly Rp100.000 is still approved by another admin (`test/cash-corrections.e2e-spec.ts`).
- [test] pos-web offers only the owner as approver above the threshold (`needsOwnerApprover`, `-cash-correction.test.ts`).
