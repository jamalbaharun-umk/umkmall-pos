# Xendit as the one payment gateway (UMK-1991)

Refs: UMK-1991. Owner decision 3 Dec 2026: UMKMall integrates with Xendit first; other gateways are dropped and the
configuration is Xendit's only. Test mode only for now: no deploy, live stays behind `PAYMENT_LIVE_ENABLED` and the
legal gate (UMK-1977).

## Goal

payment-api talks to Xendit for dynamic QRIS and for onboarding a store as a xenPlatform sub-account. The contract
of payment-api does not change, so pos-api and pos-web learn only the method name `xendit_qris`.

## What "the other gateways" were

No adapter of another real gateway existed. What existed and is removed: the verification modes designed for other
providers (`platform` for DOKU, `own_keys` for Midtrans and others), the refusal `verification_unsupported` and the
unused column `merchant_accounts.credentials_encrypted`. The local fake gateway stays, as the development and test
tool it already was (refused in production).

## Xendit APIs used (public reference, read 3 Dec 2026)

- Payments API v3, header `api-version: 2024-11-11`, basic auth with the secret key, `for-user-id` = the store's
  sub-account: `POST /v3/payment_requests` (type `PAY`, channel `QRIS`, the QR in `actions[QR_STRING]`),
  `GET /v3/payment_requests/{id}`, `POST …/cancel`, `GET /v3/payments/{id}`, `POST /v3/refunds`,
  `GET /v3/refunds?payment_id=`.
- xenPlatform: `POST /v3/accounts`, `GET` and `PATCH /v2/accounts/{id}`.
- Webhooks carry `x-callback-token`. They have no delivery id, so an event is the hash of its exact bytes.

## Decisions

- **QRIS only.** Xendit's channel table says Indonesian virtual accounts cannot be refunded through the API, which
  breaks "a PG payment is cancelled by refund" and the automatic refund of late money. VA waits for an owner
  decision.
- **Verification is `invite`.** Xendit has no API that answers the address of its verification page: it emails the
  owner an invitation (live mode). The screen points to that email in place of the "open page" button. In test mode
  Xendit makes a sub-account usable at once.
- **The sub-account id is read from our merchant account** at each call (`XenditAccounts`), and an account
  notification is mapped from Xendit's id back to ours the same way.
- **No documented idempotency key.** A refund first looks up the refunds of the payment by our key
  (`reference_id`), so it is never sent twice. A repeated charge after a lost answer can leave a second, unseen
  bill that expires unpaid; a repeated account creation can leave a spare empty sub-account.
- **Fees are reported as 0:** the payment object carries none.

- **A paid bill has a receipt only once Xendit names its payment** (`latest_payment_id`). Until then the bill is
  "paid without a receipt" and stays open; the bill's own id is never used as a receipt id (review of PR 247: the
  same money under two ids would be refunded as a duplicate).
- **A QR is shown only with the expiry we asked for.** A bill that comes back without it, or with a later one, is
  closed at Xendit and the charge fails.
- **A refund is `failed` only on a refusal that will not change** (`FINAL_REFUND_REFUSALS`); every other answer is
  asked again. A rejected key or sub-account on a charge (401, 403) is an error, not a failed payment.

## Open before the first live store (UMK-1977)

- **Who controls a v3 sub-account's money.** The owner's decision of 25 Nov 2026 was a Managed sub-account, a type
  the v2 API names. `POST /v3/accounts` has no type. Who can move a v3 sub-account's balance and set its payouts
  needs Xendit's written answer: the legal reasoning for the platform model depends on it.
- **A repeated account creation.** No idempotency key and no documented lookup: a repeat after a lost answer makes a
  second sub-account and, in live mode, a second invitation; the owner may verify the one we did not keep. Needs a
  lookup before creating again, or the id of every attempt kept.
- **Account status is read with v2** (`GET /v2/accounts/{id}`) because the reference lists no v3 read. The status
  map holds both versions' names; an unknown one stops the account from settling until it is added.
- **QRIS expiry.** Xendit's QRIS page lists an expiry of up to 48 hours and does not show the key for it. The first
  thing to confirm with test keys: with the check above, a QR that ignores our 15 minutes fails every charge.
- **QRIS refunds** are limited to 7 days and to the issuers Xendit lists; a refund outside that is `failed` and the
  owner returns the money by hand.

## Environment (payment-api)

`XENDIT_SECRET_KEY` (set = Xendit on; `xnd_development_…` needs `PAYMENT_GATEWAY_MODE=sandbox`,
`xnd_production_…` needs `live`), `XENDIT_WEBHOOK_TOKEN` (required with the key), `XENDIT_TIMEOUT_MS` (10000),
`XENDIT_API_URL` (a stand-in for tests; refused unless `NODE_ENV` is `development` or `test`).
Webhook URLs to set in Xendit's dashboard: `POST /webhooks/xendit` (payments, refunds) and
`POST /webhooks/xendit/accounts` (account status).

## Definition of Done

- [test] `src/adapters/xendit/xendit.spec.ts`: request shapes, status maps, refused against unknown outcomes,
  refund once per key, callback token in constant time, account notifications mapped to our account.
- [test] `test/xendit.e2e-spec.ts`: the real app and client against a stand-in of Xendit's HTTP API on a socket:
  onboarding, charge for the sub-account, verified notification, refund, cancel, account notification.
- [test] `src/config.spec.ts`: key and mode must agree, token required, the API address is replaced only on purpose.
- [test] `src/guards.spec.ts`: only `adapters/xendit/xendit.client.ts` calls out; the key and token are read only
  where the gateway is built.
- [test] pos-web: `xendit_qris` is "QRIS dinamis", not a test method; `invite` shows no page button.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.
- [manual] NOT DONE: one run against Xendit's test mode with real test keys. Points marked UNVERIFIED in
  `xendit.gateway.ts`: `channel_properties.expires_at` for QRIS, `latest_payment_id` on a QRIS bill, whether
  `GET /v2/accounts/{id}` reads an account made by `POST /v3/accounts`, whether a sub-account needs QRIS switched on
  by Xendit, and the shape of `GET /v3/refunds`.

## Files

- payment-api: `src/adapters/xendit/` (client, gateway, spec), `src/adapters/adapters.module.ts`,
  `src/adapters/onboarding.ts`, `src/config.ts`, `src/merchants/merchants.service.ts`,
  `src/db/schema/merchants.ts`, `drizzle/0005_drop_merchant_credentials.sql`, `test/xendit.e2e-spec.ts`,
  `test/support/xendit-stub.ts`.
- pos-api: `GATEWAY_METHODS` (+ `xendit_qris`), `drizzle/0085_xendit_gateway_method.sql`.
- pos-web: `lib/online-payments.ts`, `routes/pengaturan/pembayaran-online.tsx`, `routes/metode-pembayaran/`,
  `routes/kasir/-online.ts`.
