import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, pos, rupiah } from './_base';
import { tenants } from './tenants';

// G2b "Katalog online" (plan 2026-12-15-006, design 88): a public page of the store's "Siap tampil" products, from
// which a buyer sends an order by WhatsApp. The order waits as "Belum dicek" until someone holding the store's
// WhatsApp matches its code and accepts it into a held cart. Nothing here is a sale: no stock, no price kept beyond
// the estimate shown to the buyer.

const tenantRef = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'restrict' });

/** The owner's switch and what the public page shows. One row per store, made on first save. */
export const catalogSettings = pos
  .table(
    'catalog_settings',
    {
      tenantId: tenantRef(),
      enabled: boolean('enabled').notNull().default(false),
      // The page's address (`/k/<slug>`), unique across stores; made from the store name on first save.
      slug: text('slug').notNull(),
      waPhone: text('wa_phone'),
      delivery: boolean('delivery').notNull().default(true),
      showOutOfStock: boolean('show_out_of_stock').notNull().default(true),
      updatedAt: timestamp('updated_at', { withTimezone: true })
        .notNull()
        .defaultNow(),
    },
    (t) => [
      primaryKey({ columns: [t.tenantId] }),
      unique('catalog_settings_slug_uq').on(t.slug),
      check(
        'catalog_settings_slug_ck',
        sql`${t.slug} ~ '^[a-z0-9][a-z0-9-]{2,40}$'`,
      ),
    ],
  )
  .enableRLS();

/**
 * A buyer's order, kept at most 24 hours (design 88: "Tokolio hanya menyimpan kode, barang dan nama selama 24 jam").
 * `lines` holds product ids, quantities and the price shown to the buyer; the till prices them again when paid.
 * `address_hash` is an HMAC of the buyer's network address (never the address), for the per-address cap.
 */
export const catalogOrders = pos
  .table(
    'catalog_orders',
    {
      id: id(),
      tenantId: tenantRef(),
      code: text('code').notNull(),
      buyerName: text('buyer_name').notNull(),
      delivery: boolean('delivery').notNull(),
      note: text('note').notNull().default(''),
      lines: jsonb('lines').notNull(),
      itemCount: integer('item_count').notNull(),
      total: rupiah('total').notNull(),
      status: text('status', { enum: ['pending', 'accepted', 'rejected'] })
        .notNull()
        .default('pending'),
      rejectReason: text('reject_reason', {
        enum: ['out_of_stock', 'no_chat', 'other'],
      }),
      holdId: uuid('hold_id'),
      addressHash: text('address_hash').notNull(),
      createdAt: timestamp('created_at', { withTimezone: true })
        .notNull()
        .defaultNow(),
      expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
      decidedAt: timestamp('decided_at', { withTimezone: true }),
      decidedBy: uuid('decided_by'),
    },
    (t) => [
      unique().on(t.tenantId, t.id),
      unique('catalog_orders_tenant_code_uq').on(t.tenantId, t.code),
      index('catalog_orders_tenant_status_idx').on(
        t.tenantId,
        t.status,
        t.createdAt,
      ),
      check('catalog_orders_item_count_ck', sql`${t.itemCount} >= 1`),
      check('catalog_orders_total_ck', sql`${t.total} >= 0`),
    ],
  )
  .enableRLS();
