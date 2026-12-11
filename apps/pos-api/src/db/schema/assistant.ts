import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, pos, updatedAt } from './_base';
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
  'expiry', // free credits left at the end of their month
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
      // The store month of a grant or expiry, the purchase id of a purchase, the hold id of a usage row.
      ref: text('ref'),
      createdAt: createdAt(),
    },
    (t) => [
      index('ai_credit_ledger_tenant_at_idx').on(t.tenantId, t.createdAt),
      // One charge per hold: a second settle of the same hold finds its row and charges nothing.
      uniqueIndex('ai_credit_ledger_usage_hold_uq')
        .on(t.tenantId, t.ref)
        .where(sql`${t.kind} = 'usage'`),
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
