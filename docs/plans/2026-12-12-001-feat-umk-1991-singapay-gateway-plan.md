# Singapay as the one payment gateway (UMK-1991)

Owner decision, 2026-12-12: Tokolio takes online payments through Singapay only. The Xendit adapter of plan
[2026-12-03-006](2026-12-03-006-feat-umk-1991-xendit-gateway-plan.md) is removed and that plan is superseded. The
reference is the Singapay adapter that already runs in `umkmall-web-ordering` (`services/pay/src/adapters/singapay/`).

## Goal

A store that is verified at Singapay can take a dynamic QRIS or a bank virtual account at the till, the sale completes
when Singapay reports the money, and the owner buys AI credits through the same gateway. No other gateway's code stays
in the repo. The fake gateway stays: it is the local development and test tool, never a gateway of its own (same
reading as when Xendit became the one gateway; the owner did not object then).

## Research

Sources: Singapay's public documentation (docs.singapay.id, read 2026-12-12) and the web-ordering adapter.

| Subject | What Singapay does | What we do with it |
| --- | --- | --- |
| Hosts | Sandbox `sandbox-payment-b2b.singapay.id`, production `payment-b2b.singapay.id` | `PAYMENT_GATEWAY_MODE` `sandbox` or `live` picks the host |
| Access | Client id, client secret and API key; bearer token from `POST /api/v1.1/access-token/b2b`, signed with HMAC-SHA512 over `{client_id}_{client_secret}_{YYYYMMDD}`; only a registered server IP is answered | Token kept in memory, one retry on 401, the date tried in Jakarta time and then UTC |
| Sub-accounts | `POST /api/v1.0/accounts` with `account_type: business_managed`; the store finishes KYB on Singapay's page (`kyb_onboarding_url`); statuses `kyb_waiting_document`, `kyb_in_review`, `kyb_rejected`, `kyb_verified` | One sub-account per store, onboarding mode `hosted`. No identity document or bank account reaches the POS |
| QRIS | `POST /api/v1.0/qris-dynamic/{account}/generate-qr` with amount, expiry and `merchant_reff_no`; status by `inquiry-status/{id}`; no call closes an unpaid QR; the create call is not idempotent | `singapay_qris`. A lost answer is found again in the list by our payment id before a charge is repeated. A cancelled QR stays payable at Singapay until it expires, so late money becomes an unmatched receipt |
| Virtual account | `POST /api/v1.0/virtual-accounts/{account}`: temporary, closed amount, single use, twelve banks; `DELETE` closes an unpaid one; payments listed by `va-transactions` | `singapay_va`. The bank is chosen before the bill is made. BCA refuses a merchant name as the account name, so the name is "Pelanggan" |
| Notifications | `X-Signature`: HMAC-SHA512 over `POST:{path}:{token}:{sha256 of the sorted JSON}:{timestamp}`, keyed with the client secret; retried a minute apart | Signature checked in constant time, at most 5 minutes old, the event stored once by the hash of its bytes, then status and amount are read again from Singapay |
| Refund | No refund call for QRIS or a virtual account | `refund` always answers `failed`: the payment becomes `refund_failed`, the owner returns the money by hand and marks it "dikembalikan manual". Late money waits as `needs_review` |
| E-wallet, card | Offered by Singapay | Not built: no owner decision and no screen for them |

## Decisions

1. Xendit is removed completely: adapter, tests, stub, environment variables, the `invite` verification mode.
2. Methods: `singapay_qris` and `singapay_va`. A store's existing `xendit_qris` payment method becomes `singapay_qris`
   (migration `0100`).
3. A `platform` bill (AI credits) is made on UMKMall's own account, `SINGAPAY_ACCOUNT_ID`.
4. Refunds are manual (table above). Nothing in the POS says a refund was sent to the gateway.
5. The gateway is on only with all three credentials and mode `sandbox` or `live`. Credentials with mode `fake` are a
   boot error. `live` still needs `PAYMENT_LIVE_ENABLED` (legal gate UMK-1977).
6. Online payments in pos-api stay off outside `development` and `test` (`PaymentSync.onlineEnabled`, UMK-1977). This
   plan does not open that gate.

## Definition of Done

- `[test]` Token and notification signatures match Singapay's documented recipe (`singapay.spec.ts`).
- `[test]` A store without a verified sub-account is refused; the sub-account, its KYB link and the KYB notification
  move the merchant account (`singapay.e2e-spec.ts`).
- `[test]` A QR is paid by a signed notification; a forged, a replayed and an old one change nothing.
- `[test]` A charge whose answer was lost finds its QR again and makes no second one.
- `[test]` A refund makes no changing call to Singapay and leaves the payment `refund_failed`.
- `[test]` Money on a cancelled QR becomes an unmatched receipt.
- `[test]` A virtual account is charged with a bank, paid, and deleted on cancel.
- `[test]` A `platform` bill is made on `SINGAPAY_ACCOUNT_ID`.
- `[test]` Guards: only `singapay.client.ts` calls out; credentials are read only in `config.ts` and
  `adapters.module.ts`.
- `[test]` pos-api accepts `singapay_qris` and `singapay_va` and refuses an unknown gateway method (database check).
- `[cmd]` `npm run lint && npm run typecheck && npm test && npm run build`.
- `[cmd]` `git grep -i xendit` finds only the superseded plans, old migrations and the one line in `CLAUDE.md`.
- `[manual]` Sandbox run with real credentials (list below). Not done: it needs the owner's credentials and a
  registered server IP.

## Files

- payment-api: `src/adapters/singapay/` (`singapay.client.ts`, `singapay.signature.ts`, `singapay.gateway.ts`,
  `singapay.spec.ts`), `test/singapay.e2e-spec.ts`, `test/support/singapay-stub.ts`; `src/config.ts`,
  `src/adapters/adapters.module.ts`, `src/adapters/onboarding.ts`; `src/adapters/xendit/` and its tests deleted.
- pos-api: `src/db/schema/sales.ts` (`GATEWAY_METHODS`), `src/config.ts` (`AI_CREDIT_PAYMENT_METHOD`), migration
  `drizzle/0100_singapay_gateway_methods.sql`.
- pos-web: `lib/online-payments.ts` (names, `isVaMethod`), `routes/kasir/`, `routes/metode-pembayaran/`,
  `routes/pengaturan/pembayaran-online.tsx` (the invite branch is gone).
- `CLAUDE.md`, `README.md`, `.env.example`, `apps/payment-api/README.md`, `apps/tokolio-web/src/lib/content.ts`.

## Sandbox checklist (owner)

1. Give payment-api `SINGAPAY_CLIENT_ID`, `SINGAPAY_CLIENT_SECRET`, `SINGAPAY_API_KEY` and `SINGAPAY_ACCOUNT_ID`, with
   `PAYMENT_GATEWAY_MODE=sandbox`.
2. Register the server's public IP at Singapay. Without it every call answers 403.
3. Set the notification addresses in Singapay's dashboard: payments `<payment-api>/webhooks/singapay`, KYB
   `<payment-api>/webhooks/singapay/accounts`. If payment-api sits under a path prefix, set
   `SINGAPAY_WEBHOOK_PATH_PREFIX` to it: the signature covers the path.
4. Onboard one store, pay one QR and one virtual account, cancel one of each, mark one refund "dikembalikan manual".

## Not verified against Singapay

- Whether the sandbox reviews KYB by itself or needs Singapay's staff.
- The exact format of `expired_at` in a QR's answer (read as Jakarta time when it carries no offset).
- The dashboard's test notification is probably unsigned and will answer 401.
- Fees as reported for a virtual account (`fees.amount`) on a real payment.

## Not in this plan

- Refund by API (Singapay has none), e-wallet and card, disbursement.
- Opening online payments in production (UMK-1977).
- The validity of a virtual account (`PAYMENT_VA_TTL_SECONDS`) is still not an owner decision.
