import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, pos } from './_base';
import { tenants } from './tenants';

/**
 * UMK-2155 "Tahan keranjang": a cart a cashier put aside to serve someone else. It is NOT a sale: no stock, no
 * voucher quota, no receipt number. Only what the cashier chose is kept (product ids, units, quantities, the
 * note, discount kind and value, the customer's id); every price is computed again by the server when the cart
 * is rung up. The number is the store's daily hold counter (`takeNumber('hold')`), shared with "Menunggu #n"
 * so the two never collide on one day.
 */
export const cartHolds = pos
  .table(
    'cart_holds',
    {
      id: id(),
      tenantId: uuid('tenant_id')
        .notNull()
        .references(() => tenants.id, { onDelete: 'restrict' }),
      number: integer('number').notNull(),
      // The store day the number belongs to (Asia/Jakarta).
      day: date('day').notNull(),
      // The session actor who held it: staff id (cashier) or UMKMall user id (owner).
      actorId: uuid('actor_id').notNull(),
      actorKind: text('actor_kind', { enum: ['owner', 'cashier'] }).notNull(),
      cart: jsonb('cart').notNull(),
      itemCount: integer('item_count').notNull(),
      createdAt: createdAt(),
      // End of the next store day.
      expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
      // Opening a hold takes it, but the row stays for TAKEN_GRACE_MINUTES: a till whose answer was lost opens it again
      // and gets the same cart, never "not found".
      takenAt: timestamp('taken_at', { withTimezone: true }),
      // Who took it: only that actor may open it again inside the grace (a second cashier gets nothing).
      takenBy: uuid('taken_by'),
      // The till's key for one tap on "Tahan keranjang": a retry of the same tap returns the first hold.
      idempotencyKey: text('idempotency_key'),
    },
    (t) => [
      unique().on(t.tenantId, t.id),
      unique('cart_holds_tenant_day_number_uq').on(t.tenantId, t.day, t.number),
      unique('cart_holds_tenant_key_uq').on(t.tenantId, t.idempotencyKey),
      index('cart_holds_tenant_expires_idx').on(t.tenantId, t.expiresAt),
      check('cart_holds_item_count_ck', sql`${t.itemCount} >= 1`),
    ],
  )
  .enableRLS();
