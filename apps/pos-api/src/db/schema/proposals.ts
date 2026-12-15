import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, pos, rupiah } from './_base';
import { products } from './catalog';
import { members } from './members';
import { tenants } from './tenants';

// G2a "Usulan asisten" (plan 2026-12-15-002, design 84): proposals are worked out by rules at read time; these
// tables keep only what the owner decided. Nothing here is a message: the POS never sends one, it opens wa.me.

const tenantRef = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'restrict' });

/** The store's margin target for the price proposal, as a per cent of the selling price. */
export const proposalSettings = pos
  .table(
    'proposal_settings',
    {
      tenantId: tenantRef(),
      priceTargetPercent: integer('price_target_percent').notNull().default(10),
      updatedAt: timestamp('updated_at', { withTimezone: true })
        .notNull()
        .defaultNow(),
    },
    (t) => [
      primaryKey({ columns: [t.tenantId] }),
      check(
        'proposal_settings_target_ck',
        sql`${t.priceTargetPercent} between 1 and 90`,
      ),
    ],
  )
  .enableRLS();

export const PROPOSAL_KINDS = [
  'price',
  'winback',
  'kasbon',
  'restock',
] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];

/** "Abaikan 14 hari": one row per (store, kind, key); the key names what was set aside (a product id, a day). */
export const proposalDismissals = pos
  .table(
    'proposal_dismissals',
    {
      id: id(),
      tenantId: tenantRef(),
      kind: text('kind', { enum: PROPOSAL_KINDS }).notNull(),
      key: text('key').notNull(),
      until: timestamp('until', { withTimezone: true }).notNull(),
      createdAt: createdAt(),
    },
    (t) => [
      uniqueIndex('proposal_dismissals_key_uq').on(t.tenantId, t.kind, t.key),
      check(
        'proposal_dismissals_kind_ck',
        sql`${t.kind} in ('price', 'winback', 'kasbon', 'restock')`,
      ),
    ],
  )
  .enableRLS();

/**
 * One row each time the owner opens WhatsApp to a customer from a proposal: the 30-day win-back limit and the weekly
 * kasbon reminder limit are read from here. Never the message text.
 */
export const proposalOutreach = pos
  .table(
    'proposal_outreach',
    {
      id: id(),
      tenantId: tenantRef(),
      kind: text('kind', { enum: ['winback', 'kasbon'] }).notNull(),
      memberId: uuid('member_id')
        .notNull()
        .references(() => members.id, { onDelete: 'cascade' }),
      actorId: uuid('actor_id').notNull(),
      createdAt: createdAt(),
    },
    (t) => [
      index('proposal_outreach_member_idx').on(
        t.tenantId,
        t.kind,
        t.memberId,
        t.createdAt,
      ),
      check(
        'proposal_outreach_kind_ck',
        sql`${t.kind} in ('winback', 'kasbon')`,
      ),
    ],
  )
  .enableRLS();

export const PRICE_CHANGE_STATUSES = ['pending', 'applied', 'undone'] as const;

/**
 * A selling price changed from a proposal: now, or "besok pagi" (applied by the job at 05.00 store time). The old
 * price is kept for Urungkan; `applied_at` is what the till's "Harga baru" tag reads.
 */
export const priceChanges = pos
  .table(
    'price_changes',
    {
      id: id(),
      tenantId: tenantRef(),
      productId: uuid('product_id')
        .notNull()
        .references(() => products.id, { onDelete: 'cascade' }),
      oldPrice: rupiah('old_price').notNull(),
      newPrice: rupiah('new_price').notNull(),
      effectiveAt: timestamp('effective_at', { withTimezone: true }).notNull(),
      status: text('status', { enum: PRICE_CHANGE_STATUSES })
        .notNull()
        .default('pending'),
      appliedAt: timestamp('applied_at', { withTimezone: true }),
      createdBy: uuid('created_by').notNull(),
      createdAt: createdAt(),
    },
    (t) => [
      index('price_changes_due_idx').on(t.status, t.effectiveAt),
      index('price_changes_tenant_idx').on(t.tenantId, t.productId),
      check(
        'price_changes_ck',
        sql`${t.oldPrice} >= 0 and ${t.newPrice} > 0 and ${t.status} in ('pending', 'applied', 'undone')`,
      ),
    ],
  )
  .enableRLS();
