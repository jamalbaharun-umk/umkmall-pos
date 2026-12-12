import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  primaryKey,
  integer,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, pos, rupiah, updatedAt } from './_base';
import { tenants } from './tenants';

// Asisten POS quota (plan 2026-12-11-001). A store's credits in two buckets: `free` (the monthly grant, reset each
// store month, never carried over) and `paid` (bought, A4). One row per store, locked (`select … for update`) by every
// change, so the balance never goes below zero.
export const aiCreditAccounts = pos
  .table(
    'ai_credit_accounts',
    {
      tenantId: uuid('tenant_id')
        .primaryKey()
        .references(() => tenants.id, { onDelete: 'restrict' }),
      freeCredits: integer('free_credits').notNull().default(0),
      // The store month (Asia/Jakarta, 'YYYY-MM') the free credits belong to; another month resets them.
      freePeriod: text('free_period'),
      paidCredits: integer('paid_credits').notNull().default(0),
      updatedAt: updatedAt(),
    },
    (t) => [
      check('ai_credit_accounts_free_ck', sql`${t.freeCredits} >= 0`),
      check('ai_credit_accounts_paid_ck', sql`${t.paidCredits} >= 0`),
    ],
  )
  .enableRLS();

// Credits set aside for a model call before it runs, so two calls at once cannot spend the same credits. Replaced by
// the call's real use when it ends; a hold past `expires_at` (a crashed call) no longer counts.
export const aiCreditHolds = pos
  .table(
    'ai_credit_holds',
    {
      id: id(),
      tenantId: uuid('tenant_id')
        .notNull()
        .references(() => tenants.id, { onDelete: 'restrict' }),
      actorKind: text('actor_kind', { enum: ['owner', 'cashier'] }).notNull(),
      actorId: text('actor_id').notNull(),
      credits: integer('credits').notNull(),
      expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
      createdAt: createdAt(),
    },
    (t) => [
      index('ai_credit_holds_tenant_idx').on(t.tenantId, t.expiresAt),
      check('ai_credit_holds_credits_ck', sql`${t.credits} > 0`),
    ],
  )
  .enableRLS();

export const AI_CREDIT_KINDS = [
  'grant', // the monthly free credits
  'expiry', // free credits left at the end of their month, or paid credits 12 months after their purchase
  'usage', // a model call
  'purchase', // credits bought (A4)
  'refund', // credits taken back for a refunded purchase (A4)
] as const;

// Append only: every change of a balance is one row here, written in the transaction that changes the balance. The
// deltas of a store add up to its balance. A usage row keeps the tokens and the cost it was charged from, never the
// conversation.
export const aiCreditLedger = pos
  .table(
    'ai_credit_ledger',
    {
      id: id(),
      tenantId: uuid('tenant_id')
        .notNull()
        .references(() => tenants.id, { onDelete: 'restrict' }),
      kind: text('kind', { enum: AI_CREDIT_KINDS }).notNull(),
      freeDelta: integer('free_delta').notNull().default(0),
      paidDelta: integer('paid_delta').notNull().default(0),
      actorKind: text('actor_kind', { enum: ['owner', 'cashier'] }),
      actorId: text('actor_id'),
      // Usage rows: which provider and model answered, the tokens, what they cost and what that came to in credits
      // (more than the deltas when the balance ran out mid-call; the store is never charged below zero).
      provider: text('provider'),
      model: text('model'),
      inputTokens: integer('input_tokens'),
      outputTokens: integer('output_tokens'),
      cacheReadTokens: integer('cache_read_tokens'),
      cacheWriteTokens: integer('cache_write_tokens'),
      costMicroUsd: bigint('cost_micro_usd', { mode: 'number' }),
      creditsDue: integer('credits_due'),
      // The store month of a grant or a free expiry, the purchase id of a purchase or of its expiry, the hold id
      // of a usage row.
      ref: text('ref'),
      createdAt: createdAt(),
    },
    (t) => [
      index('ai_credit_ledger_tenant_at_idx').on(t.tenantId, t.createdAt),
      // One charge per hold: a second settle of the same hold finds its row and charges nothing.
      uniqueIndex('ai_credit_ledger_usage_hold_uq')
        .on(t.tenantId, t.ref)
        .where(sql`${t.kind} = 'usage'`),
      // One grant per purchase, whatever else fails: a second grant of the same purchase cannot be written.
      uniqueIndex('ai_credit_ledger_purchase_uq')
        .on(t.tenantId, t.ref)
        .where(sql`${t.kind} = 'purchase'`),
    ],
  )
  .enableRLS();

export const AI_CREDIT_PURCHASE_STATUSES = [
  'awaiting_payment', // the bill is out; nothing is granted
  'paid', // payment-api said paid: the credits were granted, once
  'expired', // the QR ran out unpaid
  'failed', // the gateway refused the bill
  'cancelled', // the owner gave it up, or the bill was closed some other way
] as const;
export type AiCreditPurchaseStatus =
  (typeof AI_CREDIT_PURCHASE_STATUSES)[number];

// A package of credits the store's owner buys from UMKMall (plan 2026-12-11-006, unit A4). One purchase is one bill
// at payment-api (order reference `aicredit:<id>`, attempt 1, payee `platform`); a new QR is a new purchase. A paid
// purchase is also the lot its credits are spent from: `credits_left` goes down as they are used, oldest expiry
// first, and what is left at `credits_expire_at` (12 months after payment, owner decision K4) expires.
export const aiCreditPurchases = pos
  .table(
    'ai_credit_purchases',
    {
      id: id(),
      tenantId: uuid('tenant_id')
        .notNull()
        .references(() => tenants.id, { onDelete: 'restrict' }),
      packageCode: text('package_code').notNull(),
      // What the owner pays, PPN included. The package's price when it was bought: a later price change never
      // rewrites a purchase.
      amount: rupiah('amount').notNull(),
      credits: integer('credits').notNull(),
      // payment-api's method the bill was made with (`singapay_qris`; `fake_qris` in development and tests).
      method: text('method').notNull(),
      status: text('status', { enum: AI_CREDIT_PURCHASE_STATUSES })
        .notNull()
        .default('awaiting_payment'),
      actorKind: text('actor_kind', { enum: ['owner', 'cashier'] }).notNull(),
      actorId: text('actor_id').notNull(),
      // The request's `Idempotency-Key`: a retry answers the first purchase.
      idempotencyKey: text('idempotency_key').notNull(),
      // payment-api's id of the bill, once it answered one.
      paymentId: text('payment_id'),
      paidAt: timestamp('paid_at', { withTimezone: true }),
      creditsExpireAt: timestamp('credits_expire_at', { withTimezone: true }),
      creditsLeft: integer('credits_left').notNull().default(0),
      // When the purchase ended unpaid.
      closedAt: timestamp('closed_at', { withTimezone: true }),
      createdAt: createdAt(),
      updatedAt: updatedAt(),
    },
    (t) => [
      uniqueIndex('ai_credit_purchases_key_uq').on(
        t.tenantId,
        t.idempotencyKey,
      ),
      index('ai_credit_purchases_tenant_at_idx').on(t.tenantId, t.createdAt),
      // The job reads purchases still waiting, across stores.
      index('ai_credit_purchases_awaiting_idx')
        .on(t.createdAt)
        .where(sql`${t.status} = 'awaiting_payment'`),
      // The lots a charge draws from and the expiry looks at.
      index('ai_credit_purchases_lots_idx')
        .on(t.tenantId, t.creditsExpireAt)
        .where(sql`${t.creditsLeft} > 0`),
      check('ai_credit_purchases_amount_ck', sql`${t.amount} > 0`),
      check('ai_credit_purchases_credits_ck', sql`${t.credits} > 0`),
      check(
        'ai_credit_purchases_left_ck',
        sql`${t.creditsLeft} >= 0 and ${t.creditsLeft} <= ${t.credits}`,
      ),
      // Only a paid purchase has a payment time, an expiry and credits left.
      check(
        'ai_credit_purchases_paid_ck',
        sql`(${t.status} = 'paid') = (${t.paidAt} is not null)
          and (${t.status} = 'paid') = (${t.creditsExpireAt} is not null)
          and (${t.status} = 'paid' or ${t.creditsLeft} = 0)`,
      ),
    ],
  )
  .enableRLS();

// The owner's "Mencatat" switch for Asisten POS (A3, design 73 rule): off (no row) means the assistant only reads.
// On lets any staff member make drafts with the tools their own permissions allow; nothing is saved without their tap.
export const assistantSettings = pos
  .table('assistant_settings', {
    tenantId: uuid('tenant_id')
      .primaryKey()
      .references(() => tenants.id, { onDelete: 'restrict' }),
    writeEnabled: boolean('write_enabled').notNull().default(false),
    // Asisten otomatis (A5, design 81). All off by default; only the owner changes them.
    autoEnabled: boolean('auto_enabled').notNull().default(false),
    autoSummary: boolean('auto_summary').notNull().default(false),
    autoAlerts: boolean('auto_alerts').notNull().default(false),
    autoPromo: boolean('auto_promo').notNull().default(false),
    // Store hour (0-23) the morning summary and the day's alerts are made.
    autoHour: integer('auto_hour').notNull().default(7),
    autoAlertKinds: text('auto_alert_kinds')
      .array()
      .notNull()
      .default(sql`'{stock_low,kasbon_due,sales_drop,cash_diff}'::text[]`),
    // Most credits the automatic messages may use in a store month.
    autoMonthlyCap: integer('auto_monthly_cap').notNull().default(40),
    // The home page asks the owner once.
    autoPromptDismissed: boolean('auto_prompt_dismissed')
      .notNull()
      .default(false),
    // Preset assistants the owner turned on (A6, design 82): Asisten Kasir alone until the owner chooses.
    personas: text('personas')
      .array()
      .notNull()
      .default(sql`'{kasir}'::text[]`),
    updatedAt: updatedAt(),
  })
  .enableRLS();

export const ASSISTANT_DRAFT_STATUSES = [
  'pending', // shown as a card, waiting for Simpan or Batal
  'saving', // Simpan was tapped and the route is being called
  'saved',
  'cancelled',
  'failed', // the route refused it (nothing was written)
] as const;

// A write the assistant prepared (A3). Only the person who asked can save it, by tapping Simpan: the model never
// saves. `input` is what will be sent to the route; `view` is the card the screen shows (labels and values).
export const assistantDrafts = pos
  .table(
    'assistant_drafts',
    {
      id: id(),
      tenantId: uuid('tenant_id')
        .notNull()
        .references(() => tenants.id, { onDelete: 'restrict' }),
      actorKind: text('actor_kind', { enum: ['owner', 'cashier'] }).notNull(),
      actorId: text('actor_id').notNull(),
      tool: text('tool').notNull(),
      input: jsonb('input').notNull(),
      view: jsonb('view').notNull(),
      status: text('status', { enum: ASSISTANT_DRAFT_STATUSES })
        .notNull()
        .default('pending'),
      // The created row's id once saved; the route's refusal, in its own words, once failed.
      resultRef: text('result_ref'),
      message: text('message'),
      savingAt: timestamp('saving_at', { withTimezone: true }),
      createdAt: createdAt(),
      updatedAt: updatedAt(),
    },
    (t) => [index('assistant_drafts_tenant_idx').on(t.tenantId, t.createdAt)],
  )
  .enableRLS();

export const AUTO_KINDS = ['summary', 'alerts', 'promo'] as const;
export const AUTO_STATUSES = [
  'ready', // made (with the assistant's words, or plain alerts while paused)
  'failed', // the model did not answer: nothing charged, tried again later
  'paused', // not made: quota at the reserve, monthly cap reached, or the assistant is off
] as const;

// What Asisten otomatis made for a store on a store day (A5, design 81): one row per (kind, day). `facts` is what
// the screen shows beside the words (figures, product names, counts): never a customer's name, phone or note.
export const assistantAutoMessages = pos
  .table(
    'assistant_auto_messages',
    {
      id: id(),
      tenantId: uuid('tenant_id')
        .notNull()
        .references(() => tenants.id, { onDelete: 'restrict' }),
      kind: text('kind', { enum: AUTO_KINDS }).notNull(),
      day: date('day').notNull(),
      status: text('status', { enum: AUTO_STATUSES }).notNull(),
      body: text('body'),
      facts: jsonb('facts').notNull(),
      credits: integer('credits').notNull().default(0),
      // Why it is paused: `quota` (at the reserve), `cap` (monthly cap reached) or `off` (no AI provider).
      reason: text('reason'),
      attempts: integer('attempts').notNull().default(0),
      nextTryAt: timestamp('next_try_at', { withTimezone: true }),
      draftId: uuid('draft_id'),
      createdAt: createdAt(),
      updatedAt: updatedAt(),
    },
    (t) => [
      uniqueIndex('assistant_auto_messages_day_uq').on(
        t.tenantId,
        t.kind,
        t.day,
      ),
      check('assistant_auto_messages_credits_ck', sql`${t.credits} >= 0`),
    ],
  )
  .enableRLS();

// When a person last opened Asisten otomatis's inbox: later messages they may see are "Baru".
export const assistantAutoSeen = pos
  .table(
    'assistant_auto_seen',
    {
      tenantId: uuid('tenant_id')
        .notNull()
        .references(() => tenants.id, { onDelete: 'restrict' }),
      actorKind: text('actor_kind', { enum: ['owner', 'cashier'] }).notNull(),
      actorId: text('actor_id').notNull(),
      seenAt: timestamp('seen_at', { withTimezone: true }).notNull(),
    },
    (t) => [primaryKey({ columns: [t.tenantId, t.actorKind, t.actorId] })],
  )
  .enableRLS();

export const ASSISTANT_CONNECTION_STATUSES = [
  'pending', // the owner was sent to the provider's sign-in page
  'connected',
  'needs_reauth', // the provider's sign-in ended: "Perlu masuk lagi"
] as const;

// A store's connection to an outside service for the assistants (A6, design 82). Google, Meta and Canva sign-ins are
// held by Composio: POS keeps only Composio's connected account id (`account_ref`), never a token. One row per
// connector per store; only the owner connects and disconnects (audited). Disconnecting deletes the row after
// Composio deleted the account and revoked the grant; the U8 purge does the same first.
export const assistantConnections = pos
  .table(
    'assistant_connections',
    {
      id: id(),
      tenantId: uuid('tenant_id')
        .notNull()
        .references(() => tenants.id, { onDelete: 'restrict' }),
      connector: text('connector').notNull(),
      accountRef: text('account_ref').notNull(),
      status: text('status', { enum: ASSISTANT_CONNECTION_STATUSES })
        .notNull()
        .default('pending'),
      createdAt: createdAt(),
      updatedAt: updatedAt(),
    },
    (t) => [
      uniqueIndex('assistant_connections_tenant_connector_uq').on(
        t.tenantId,
        t.connector,
      ),
    ],
  )
  .enableRLS();

// "Log aktivitas asisten" (design 82 screen 5d): every outbound action a person approved. Who, what, where to and
// when; never the message, the file or a phone number.
export const assistantOutboundLog = pos
  .table(
    'assistant_outbound_log',
    {
      id: id(),
      tenantId: uuid('tenant_id')
        .notNull()
        .references(() => tenants.id, { onDelete: 'restrict' }),
      persona: text('persona'),
      connector: text('connector').notNull(),
      action: text('action').notNull(),
      target: text('target').notNull(),
      actorKind: text('actor_kind', { enum: ['owner', 'cashier'] }).notNull(),
      actorId: text('actor_id').notNull(),
      createdAt: createdAt(),
    },
    (t) => [
      index('assistant_outbound_log_tenant_idx').on(t.tenantId, t.createdAt),
    ],
  )
  .enableRLS();
