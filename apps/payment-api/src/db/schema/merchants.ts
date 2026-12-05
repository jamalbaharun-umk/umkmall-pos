import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, payment, tenantId, updatedAt } from './_base';

/** The allowed moves are in src/merchants/transitions.ts. */
export const MERCHANT_STATUSES = [
  'not_submitted',
  'submitted',
  'needs_fix',
  'rejected',
  'verified',
  'active',
  'suspended',
] as const;
export type MerchantStatus = (typeof MERCHANT_STATUSES)[number];

const inList = (values: readonly string[]) =>
  sql.raw(values.map((v) => `'${v}'`).join(', '));

// A store's sub-account at one payment gateway (UMK-2019): one row per (tenant, provider).
// What is kept is the short draft the owner typed and what the gateway said. No identity document, identity
// number or bank account is ever stored here: the owner gives those to the gateway on the gateway's own page.
export const merchantAccounts = payment
  .table(
    'merchant_accounts',
    {
      // Also the reference and the idempotency key we give the gateway.
      id: id(),
      tenantId: tenantId(),
      // An onboarding adapter's provider name. Text: a new adapter needs no migration.
      provider: text('provider').notNull(),
      // The environment's mode when the account was created (fake, sandbox, live). A charge needs it to be
      // the environment's mode still: a sandbox account never takes live money.
      mode: text('mode').notNull(),
      status: text('status').$type<MerchantStatus>().notNull(),
      // Why the gateway asked for a fix, rejected or suspended. Shown to the owner.
      statusReason: text('status_reason'),
      // The gateway's reference of the account, opaque to us. Never answered by any route.
      providerAccountId: text('provider_account_id'),
      // The draft. Each may be empty until the owner submits.
      businessType: text('business_type').$type<'individual' | 'company'>(),
      businessName: text('business_name'),
      email: text('email'),
      phone: text('phone'),
      termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }),
      // The submitted draft has not reached the gateway yet: set by every submit, cleared when the gateway
      // took it (created the sub-account, or took the corrected draft of an existing one). While it is set
      // the gateway's status is about an OLDER draft and is never applied.
      draftUndelivered: boolean('draft_undelivered').notNull().default(false),
      // One caller at a time delivers a submit to the gateway (security audit 2026-12-04): set when a delivery is
      // claimed, cleared with the marker or when the call fails. A claim older than DELIVERY_LEASE_MS is free again.
      deliveryClaimedAt: timestamp('delivery_claimed_at', {
        withTimezone: true,
      }),
      // The methods the owner switched on. A charge needs status `active` and the method in this list.
      enabledMethods: text('enabled_methods')
        .array()
        .notNull()
        .default(sql`'{}'::text[]`),
      submittedAt: timestamp('submitted_at', { withTimezone: true }),
      // Last time the gateway was asked about this account.
      lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
      // How new the gateway's word is that `status` was last set or confirmed from: the gateway's own time
      // of the account's last change. An answer older than this is discarded under the row lock. Null for
      // a gateway that gives no such time: `sync_version` orders its answers instead.
      statusObservedAt: timestamp('status_observed_at', {
        withTimezone: true,
      }),
      // Counts the gateway answers applied to this row. An answer without the gateway's own time is applied
      // only when no other answer was applied since the row was read; otherwise the gateway is asked again.
      syncVersion: integer('sync_version').notNull().default(0),
      // Last time the reconciliation tried this account, also when the gateway did not answer: an account
      // that keeps failing goes to the back of the queue instead of holding its head.
      reconcileAttemptedAt: timestamp('reconcile_attempted_at', {
        withTimezone: true,
      }),
      createdAt: createdAt(),
      updatedAt: updatedAt(),
    },
    (t) => [
      uniqueIndex('merchant_accounts_tenant_provider').on(
        t.tenantId,
        t.provider,
      ),
      uniqueIndex('merchant_accounts_provider_account').on(
        t.provider,
        t.providerAccountId,
      ),
      // The reconciliation reads accounts by status and age across tenants.
      index('merchant_accounts_status_synced').on(t.status, t.lastSyncedAt),
      check(
        'merchant_accounts_status',
        sql`${t.status} in (${inList(MERCHANT_STATUSES)})`,
      ),
      check(
        'merchant_accounts_mode',
        sql`${t.mode} in ('fake', 'sandbox', 'live')`,
      ),
    ],
  )
  .enableRLS();

// Audit trail: one row per status change and per method switched on or off. Rows are only ever inserted.
export const merchantAccountEvents = payment
  .table(
    'merchant_account_events',
    {
      id: id(),
      tenantId: tenantId(),
      merchantAccountId: uuid('merchant_account_id')
        .notNull()
        .references(() => merchantAccounts.id, { onDelete: 'restrict' }),
      fromStatus: text('from_status').$type<MerchantStatus>(),
      toStatus: text('to_status').$type<MerchantStatus>().notNull(),
      // submit, toggle, webhook, sync, reconciliation
      source: text('source').notNull(),
      // Caller-supplied reference of who asked; `system` for the gateway's news.
      actorRef: text('actor_ref').notNull(),
      note: text('note'),
      createdAt: createdAt(),
    },
    (t) => [
      index('merchant_account_events_tenant_account').on(
        t.tenantId,
        t.merchantAccountId,
      ),
    ],
  )
  .enableRLS();

export type MerchantWebhookState =
  'received' | 'processed' | 'unmatched' | 'failed';

// Inbox of the gateway's account notifications, once per (provider, event). The body is NOT kept: a real
// gateway's may carry the owner's personal data, and the status is read again from the gateway anyway.
export const merchantWebhookEvents = payment
  .table(
    'merchant_webhook_events',
    {
      id: id(),
      // Null until the event is matched to one of our accounts: the tenant comes from that row, never from
      // the payload. The column exists so the tenant purge covers this table too.
      tenantId: uuid('tenant_id'),
      provider: text('provider').notNull(),
      eventId: text('event_id').notNull(),
      // Our merchant account id, as the gateway sent it back.
      reference: text('reference'),
      merchantAccountId: uuid('merchant_account_id').references(
        () => merchantAccounts.id,
        { onDelete: 'restrict' },
      ),
      state: text('state')
        .$type<MerchantWebhookState>()
        .notNull()
        .default('received'),
      attempts: integer('attempts').notNull().default(0),
      processedAt: timestamp('processed_at', { withTimezone: true }),
      createdAt: createdAt(),
    },
    (t) => [
      uniqueIndex('merchant_webhook_events_provider_event').on(
        t.provider,
        t.eventId,
      ),
      index('merchant_webhook_events_state').on(t.state, t.createdAt),
    ],
  )
  .enableRLS();
