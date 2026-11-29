# UMK-1960: PostHog server events

The epic plan names server analytics: `pos_store_created`, `pos_sale_completed`, `pos_shift_closed`
(`pos_handoff_started` belonged to the shared-cookie handoff, which is gone since UMK-2065). pos-api sent none.

## Goal

Each of the three events reaches PostHog once per action, after the action's transaction commits, carrying no
personal data and no money amounts; without a PostHog key nothing is sent and nothing fails.

## Design

- `src/analytics/analytics.ts`: a global `Analytics` service (`AnalyticsModule`). Env `POSTHOG_KEY` (unset = off)
  and `POSTHOG_HOST` (default `https://us.i.posthog.com`; EU projects set theirs). Posts to `/i/v0/e/`.
- The person is the store: `distinct_id` = tenant id, `$process_person_profile: false`. No UMKMall user id, name,
  phone, note or amount. Properties are a typed fixed set per event (`EventProperties`):
  - `pos_store_created`: none. Fired by `findOrCreateTenant` when its insert made the store (OTP, dev, agent).
  - `pos_sale_completed`: `actor_kind`, `payment_kind`, `completion` (`at_once` from `SalesService.create` when
    the insert completed the sale; `on_payment` from `PaymentSync.applyToSale` only when that write completed it,
    not when another worker had). A replayed request returns before either.
  - `pos_shift_closed`: `actor_kind`, `sales_count`. After the close commits; a second close refuses first.
- Sending runs in the background (tracked promises, `flush()` for tests and shutdown), 3 s timeout, never throws;
  a failure logs the event name and status or error name only.

## Definition of Done

- [test] Store created once (a second sign-in sends nothing), keyed by the tenant, without the user id.
- [test] A cash sale sends one event and its replay none; properties are exactly the kinds (no amount, note, name).
- [test] With payment-api on, the payment step's completion sends one `on_payment` event.
- [test] Shift closed once, a refused second close sends nothing.
- [test] PostHog answering 500 or unreachable: the action still succeeds. No key: nothing sent.
- [test] Revert-red: a replay that also reported makes the test fail.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build`.

## Not covered

- A real PostHog project and its key (set per environment at deploy, M3). The `pos-enabled` feature flag of the
  epic plan is separate.
