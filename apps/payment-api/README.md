# payment-api

[← Back to the project README](../../README.md)

The one service that records payments and talks to payment gateways. NestJS 11, Drizzle ORM, its **own** PostgreSQL
database `payment`. Only other services call it ([pos-api](../pos-api/README.md)); never expose it to a browser.

- Every route except `/health` and gateway webhooks needs the header `X-Payment-Service-Key`; the store comes from
  `X-Tenant-Id`.
- Cash, card terminal and static QRIS are recorded without any outside call.
- One real gateway: [Singapay](#singapay). Live money waits for a legal review. Only adapters may talk to a gateway.
- A payment has a payee: `merchant` (the store's own gateway sub-account, the default) or `platform` (UMKMall's own
  account, used only for the POS assistant's credits; no `for-user-id`, and the store's merchant account is not
  checked).

## Run

Create the database and role once ([`ops/payment-role.sql`](../../ops/payment-role.sql); steps in
[installation](../../README.md#-installation)).

```bash
npm run build -w payment-api
```

```bash
DATABASE_URL=postgres://payment_app:<key>@localhost:5544/payment npm run db:migrate -w payment-api
```

```bash
NODE_ENV=development PAYMENT_ADAPTERS=fake DATABASE_URL=postgres://payment_app:<key>@localhost:5544/payment PAYMENT_SERVICE_KEY=local-payment-service-key npm run start -w payment-api
```

Port 3001 by default. Optional payment-flow settings are listed in [`.env.example`](../../.env.example).

## Singapay

Dynamic QRIS (`singapay_qris`) and virtual accounts at twelve banks (`singapay_va`), plus store onboarding: each store
is a `business_managed` sub-account whose owner verifies on Singapay's own KYB page. It is on only when
`SINGAPAY_CLIENT_ID`, `SINGAPAY_CLIENT_SECRET` and `SINGAPAY_API_KEY` are set, with `PAYMENT_GATEWAY_MODE` `sandbox`
(Singapay's sandbox host) or `live` (its production host); mode `fake` with credentials is a boot error.

- Singapay answers only a server whose IP address is registered in its dashboard.
- Webhook URLs to set there: Transaction (Money In) `<payment-api>/webhooks/singapay`, KYB
  `<payment-api>/webhooks/singapay/accounts`. Each is signed with the client secret over its exact path; set
  `SINGAPAY_WEBHOOK_PATH_PREFIX` when a proxy puts a prefix before `/webhooks`.
- No refund by API: Singapay refunds neither QRIS nor a virtual account, so a refund is answered `refund_failed` at
  once and the owner returns the money by hand. It cannot close an unpaid QR either; a virtual account is deleted.
- `SINGAPAY_ACCOUNT_ID` is UMKMall's own account, used only for a bill whose payee is the platform.

Tested against a stand-in of Singapay's API (`test/support/singapay-stub.ts`), not yet against Singapay itself. Details
and the list of what must be checked in the sandbox are in the
[Singapay plan](../../docs/plans/2026-12-12-001-feat-umk-1991-singapay-gateway-plan.md).

## Fake gateway

For local work only (`PAYMENT_ADAPTERS=fake` with `NODE_ENV` set to `development` or `test`; anything else fails at
start). Methods `fake_qris` and `fake_va`; bills live in memory. Controls, with the same two headers:

| Route under `/dev/fake-gateway` | Effect |
|---|---|
| `GET payments` | List bills |
| `POST payments/:providerRef/pay` · `fail` · `expire` · `late-pay` · `webhook` | Play the customer or the gateway |
| `POST refunds/:id/succeed` · `fail` | Finish a refund |
| `GET account`, `POST account/approve` · `needs-fix` · `reject` · `suspend` | Store onboarding |

More in the [fake gateway plan](../../docs/plans/2026-11-25-003-feat-umk-1991-fake-gateway-plan.md).

## Main routes

`/payments` (charge, close, sync, cancel, void, refund), `/merchant-accounts` (gateway onboarding),
`/unmatched-receipts` (money that matches no payment), `/webhooks/:provider`, `/internal/tenants/purge`, `/health`.

## Test

```bash
PAYTEST_DB=pay_mine npm test -w payment-api
```

## Libraries

NestJS 11, Drizzle ORM, `postgres`, zod, RxJS; Jest, Supertest, ESLint.
