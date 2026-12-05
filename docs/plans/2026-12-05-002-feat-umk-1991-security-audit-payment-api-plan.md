---
title: Security audit 2026-12-04, batch 3 (payment-api onboarding)
date: 2026-12-05
unit: UMK-1991
status: done
---

# payment-api fixes from the security audit

## Goal

Close `payment-api/merchants/concurrent-submit-duplicate-xendit-subaccount` (low, confirmed): overlapping submits of
one store's draft each reached `XenditGateway.createAccount` (no idempotency key at Xendit), so six submits made six
sub-accounts on UMKMall's xenPlatform and kept one. Also check the gateway's verification link before it reaches the
owner's screen. Money code: reviewed with extra care.

## Design

- `merchant_accounts.delivery_claimed_at` (migration 0006): `deliver()` claims the submit with one
  `update … where draft_undelivered and submitted_at = <this submit> and (claim is null or older than
  DELIVERY_LEASE_MS)` before it calls the gateway. Only the claimant calls `createAccount`/`updateAccount`; another
  submit answers the stored account, and the reconciliation leaves the row for the claimant (its answer would be
  discarded under `draft_undelivered` anyway).
- A new sub-account id is stored at once under the claim, so a failure after the create never makes a second one on
  the retry. A failed call frees the claim; the delivery clears the claim with the marker.
- Lease 5 minutes: two gateway calls at the longest allowed timeout (60 s), with room. A crashed holder delays the
  delivery by at most that.
- `verificationLink` answers only an `https:` URL without credentials (`isSafeLink`, else 503
  `gateway_unavailable`); pos-api checks the same (`safeLinkOf`) before it answers the owner.

## Definition of Done

- [test] Six overlapping submits make one `createAccount` call, one sub-account, and leave no claim
  (`test/merchants.e2e-spec.ts`; revert-red: six calls without the claim).
- [test] A failed delivery frees its claim and the repeat delivers (`test/merchants.e2e-spec.ts`).
- [test] `isSafeLink` / `safeLinkOf` refuse other schemes and credentials (`src/merchants/safe-link.spec.ts`,
  pos-api `src/payments-client/safe-link.spec.ts`).
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Deploy

Migration 0006 only adds a nullable column, so a rolling deploy works; while old instances still run they deliver
without claiming, as before, so the protection holds once every instance is on the new version.

## Follow-up (PR 274 review)

- [test] A delivery that outlived its lease keeps the sub-account it made (stored where none is stored yet, claim or not) but leaves `draft_undelivered` and the claim to the new holder (`mine` on the final clear). Proven revert-red.
- Remaining gap, accepted: if the database write fails right after Xendit's `createAccount` succeeded, the sub-account id is lost and the next delivery creates another. Xendit's create takes no idempotency key, so only a lookup by our reference at Xendit could close it; the orphan is visible in Xendit's dashboard for manual clean-up.
