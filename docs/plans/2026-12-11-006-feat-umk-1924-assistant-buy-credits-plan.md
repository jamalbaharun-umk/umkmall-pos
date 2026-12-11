# Asisten POS, step 4: buying credits with QRIS (A4)

Unit A4 of plan [2026-12-11-001](2026-12-11-001-feat-umk-1924-assistant-provider-quota-plan.md). Design 73 v5 (chat and
buy credits, owner approved 2026-12-11). The store's owner buys a package of assistant credits and pays it with QRIS.
The money goes to UMKMall's own Xendit account, not to the store's sub-account.

## Decisions this plan builds on (owner approved)

- Packages: Rp10.000 = 100 credits, Rp25.000 = 300, Rp50.000 = 700 (`src/assistant/packages.ts`). A purchase keeps its
  own price and credits.
- Paid credits end 12 months after the payment (K4). Spending order: the month's free credits, then paid credits from
  the purchase that expires first.
- Only a holder of `payments.manage` buys (the owner by default), in a person's session: never UMKMall's agent, never
  a helper.
- payment-api gets a payee. `merchant` (the default, everything a store sells) bills the store's own gateway account;
  `platform` bills UMKMall's own account: no `for-user-id` at Xendit, and no check of the store's `merchant_accounts`
  row (the store need not be onboarded). Only a gateway method takes it. The live switch still applies.
- The receipt shows the total only, no DPP or PPN: UMKMall is not a PKP (owner, 2026-12-11). UMKMall sells, the store buys.

## How it works

- **One purchase is one bill.** `pos.ai_credit_purchases` row, written `awaiting_payment` before anything is billed
  (the request's `Idempotency-Key` makes a repeat answer the first purchase). After the commit pos-api charges
  payment-api: order reference `aicredit:<purchaseId>`, attempt 1 (charge key `aicredit:<purchaseId>:1`), method
  `AI_CREDIT_PAYMENT_METHOD` (`xendit_qris`; `fake_qris` only with `NODE_ENV` development or test), payee `platform`.
  "Buat QR baru" is a new purchase with its own bill: the renew-intent machinery of a sale is not needed, because a
  purchase holds no stock and no shift.
- **The outcome is payment-api's.** The waiting screen polls (`GET …/purchases/:id`, stored status), the owner can
  ask for a check (`POST …/check`, payment-api asks the gateway) and the payment job repeats what a request could not
  finish (`PaymentSync.addSweep`, kind `credit_purchase`, with the job's parking and its stop at the first unanswered
  call). A purchase ends unpaid only on a payment payment-api says is closed; with no payment at all, a cancel or the
  job first closes the charge key (`POST /payments/close`).
- **Credits are granted once.** `QuotaService.grantPurchase`: under the store's `ai_credit_accounts` row lock, one
  statement moves the purchase from `awaiting_payment` to `paid`; only the caller whose statement changed the row
  writes the `purchase` ledger row, raises the paid balance and writes the audit row (`ai_credit_purchase`), all in
  that transaction. A unique index on the ledger (`kind = 'purchase'`, per purchase) is the second wall.
- **No payment-api call inside a transaction.** `payments-client/credit-payments.service.ts` opens none: it reads the
  purchase, asks payment-api, then calls `assistant/purchases.service.ts` or the quota service, which never call
  payment-api (guard test).
- **Lots.** A paid purchase is the lot its credits are spent from (`credits_left`, `credits_expire_at`). Every lock of
  the account first expires lots past their date (an `expiry` ledger row naming the purchase).
- **Where it is on.** `CreditPayments.enabled`: payment-api is on, and `NODE_ENV` is explicitly development or test or
  `AI_CREDIT_PURCHASES_ENABLED` is set (the legal gate UMK-1977 is the owner's to lift). payment-api's live mode stays
  behind `PAYMENT_LIVE_ENABLED`.

## Out of scope

- Refunds of a credit purchase (the ledger kind `refund` stays unused). Money that arrives after a bill closed is
  payment-api's unmatched receipt and is returned by its automatic refund, as for a sale.
- A tax invoice (faktur pajak) and UMKMall's legal name and NPWP on the receipt: the receipt shows what the code knows.
- Changing package prices from a screen.

## Definition of Done

- [test] payment-api: a `platform` charge of a gateway method is billed for a store with no `merchant_accounts` row,
  and for one whose account is suspended; the same store's `merchant` charge is still refused (`merchant_not_active`).
- [test] payment-api: `platform` with a till method answers 422 `payee_not_supported`; an unknown payee 422; live
  mode without the live switch still answers `live_disabled`; a key replays; the key of a platform charge is refused
  for the same order paid to the store; `POST /payments/close` closes a platform key.
- [test] payment-api: a platform payment becomes paid on the gateway's word; late money on its closed bill is an
  unmatched receipt; another store gets 404 on it (read, sync, cancel, fake-gateway controls).
- [test] Xendit adapter: charge, status, refund and cancel of a platform payment send no `for-user-id` and never
  read the store's sub-account; a merchant payment of a store without a sub-account is still not sent. Proven red
  once by removing the rule.
- [test] pos-api: the three packages, in whole rupiah (`packages.spec.ts`).
- [test] pos-api: a purchase makes a `platform` bill (`aicredit:<id>`, key `aicredit:<id>:1`) for a store without a
  gateway account, shows only the QR and its times, and grants the credits when payment-api says paid, with the ledger
  row, the audit row and an expiry 12 months after the payment.
- [test] pos-api: ten polls, four checks and the job at once grant a purchase once (proven red once by removing the
  status condition of the grant).
- [test] pos-api: a repeat of the request answers the same purchase and bill; the key for another package is refused.
- [test] pos-api: an expired QR ends the purchase only when payment-api says so; late money grants nothing; a cancel
  closes the bill; a bill paid before the cancel makes the purchase paid; a refused bill fails the purchase with its
  key closed; no answer from payment-api answers 503 and the same request gets the bill later; the job closes the key
  of a purchase whose charge never arrived; a payment of another amount grants nothing.
- [test] pos-api: store B gets 404 on store A's purchase (read, check, cancel, receipt) and lists only its own; a
  cashier without `payments.manage` and UMKMall's agent get 403 on every route; bad input answers 422.
- [test] pos-api: free credits are spent first, then the purchase that expires first; what is left of a purchase
  expires 12 months after payment and not a day earlier, once (proven red once by removing the expiry).
- [test] pos-api: the receipt shows seller, buyer and the total, without PPN; an unpaid purchase answers 409 `not_a_receipt`;
  without payment-api buying is off (409 `credit_purchase_unavailable`).
- [test] Guards: the platform payee is named only in `credit-payments.service.ts`; that file opens no transaction
  (proven red once); the purge test seeds `ai_credit_purchases`.
- [test] pos-web: the buy screen's logic (`-credits.test.ts`): what a purchase shows in each state, when it polls,
  the receipt's lines.
- [cmd] `npm run lint && npm run typecheck && npm run build`; pos-api, payment-api and pos-web suites.
- [qa] `/asisten/kuota` on a phone and a desktop width: choose a package, the QR and its time, paid, expired with
  "Buat QR baru", the receipt, the purchase history with its pager.

## Files

- payment-api: `src/db/schema/payments.ts` (`payee`), migration `0007_payment_payee`, `src/payments/payments.schemas.ts`,
  `payments.service.ts`, `settlement.service.ts` (`toRef`), `src/merchants/merchants.service.ts` (`chargeRefusal`),
  `src/adapters/adapter.ts` (`PaymentRef.payee`), `src/adapters/xendit/xendit.gateway.ts`.
- pos-api: `src/assistant/packages.ts`, `purchases.service.ts`, `purchases.controller.ts`, `quota.service.ts`;
  `src/payments-client/credit-payments.service.ts`, `payments.client.ts` (`payee`), `payment-sync.service.ts`
  (`addSweep`), `payments.module.ts`; `src/db/schema/assistant.ts`, `payment-sync.ts`; migration
  `0093_ai_credit_purchases`; `src/audit/events.ts`; `src/analytics/analytics.ts`; `src/config.ts`; `.env.example`.
- pos-web: `src/routes/asisten/kuota.tsx`, `-credits.ts`, `-credits-api.ts`, `index.tsx` ("Beli kuota");
  `src/routes/pengaturan/-log-helpers.ts`; `src/lib/describe-error.ts`.

## Tests to add

- payment-api: `test/platform-payee.e2e-spec.ts`, `src/adapters/xendit/xendit.spec.ts`.
- pos-api: `src/assistant/packages.spec.ts`, `test/assistant-credits.e2e-spec.ts`, `src/guards.spec.ts`,
  `test/purge.e2e-spec.ts`.
- pos-web: `src/routes/asisten/-credits.test.ts`.

## Not exercised

- A real Xendit call on the platform account (no test keys here). The reference says a call without `for-user-id` is
  made on the account of the key; that needs one run with test keys, with the notes marked UNVERIFIED in
  `xendit.gateway.ts`.

## Open questions for the owner

- Answered 2026-12-11: UMKMall is not a PKP, so no PPN on the receipt.
- Buying is off outside development and test until `AI_CREDIT_PURCHASES_ENABLED` is set. When does the legal gate
  (UMK-1977) allow it?

## Before `AI_CREDIT_PURCHASES_ENABLED` is turned on (review of PR 295)

- Money that arrives on a purchase that was cancelled or expired is not granted. payment-api keeps it as an
  unmatched receipt (`needs_review`), and today it is refunded only when `PAYMENT_LATE_AUTO_REFUND` is on. Before
  going live, either turn that on for platform payments, or show UMKMall's team a list of such receipts so they can
  refund by hand. A store's "Perlu ditinjau" never lists platform money.
- One real run with Xendit test keys on UMKMall's own account: charge, webhook, status, and late money.
- PPN: none, since UMKMall is not a PKP. If that changes, the receipt needs DPP, PPN, UMKMall's legal name and NPWP.
