import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  integer,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, pos, rupiah } from './_base';
import { products } from './catalog';
import { tenants } from './tenants';

// U3 stock (ported from Lakasir `stocks`): batches are the only truth for on-hand quantity
// (Lakasir also kept `products.stock`, drifting from its batches). Writes go through StockService only.

const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'restrict' });

// UMK-2132: `production` is the finished product of a production run (src/production/).
export const STOCK_SOURCES = [
  'opening',
  'purchase',
  'adjustment',
  'production',
] as const;
export type StockSource = (typeof STOCK_SOURCES)[number];
export const STOCK_REASONS = [
  'opening',
  'sale',
  'sale_void',
  'purchase',
  'opname',
  // UMK-1970: units sent back to the supplier, out of the purchase's own batch.
  'purchase_return',
  // UMK-1970: a return undone, the units back into the batch they left.
  'purchase_return_reversal',
  // UMK-2132: a production run's finished batch in, and its ingredients out.
  'production',
  'production_use',
  // a6-07: units written off (damaged, lost, expired, used by the store); ref_id = pos.stock_write_offs.id.
  'write_off',
] as const;
export type StockReason = (typeof STOCK_REASONS)[number];

export const stockBatches = pos
  .table(
    'stock_batches',
    {
      id: id(),
      tenantId: tenantId(),
      // Same tenant as the batch: StockService checks the product before every write.
      productId: uuid('product_id')
        .notNull()
        .references(() => products.id, { onDelete: 'restrict' }),
      qtyInitial: integer('qty_initial').notNull(),
      qtyRemaining: integer('qty_remaining').notNull(),
      unitCost: rupiah('unit_cost').notNull(),
      receivedAt: timestamp('received_at', { withTimezone: true })
        .notNull()
        .defaultNow(),
      // UMK-2087: optional best-before date (a store calendar day); null for stock that does not expire.
      expiresAt: date('expires_at', { mode: 'string' }),
      source: text('source', { enum: STOCK_SOURCES }).notNull(),
      sourceId: uuid('source_id'),
      createdAt: createdAt(),
    },
    (t) => [
      index('stock_batches_fifo_idx').on(t.tenantId, t.productId, t.receivedAt),
      check(
        'stock_batches_qty_ck',
        sql`${t.qtyInitial} > 0 and ${t.qtyRemaining} >= 0 and ${t.qtyRemaining} <= ${t.qtyInitial}`,
      ),
      check('stock_batches_cost_ck', sql`${t.unitCost} >= 0`),
      check(
        'stock_batches_source_ck',
        sql`${t.source} in ('opening', 'purchase', 'adjustment', 'production')`,
      ),
    ],
  )
  .enableRLS();

export const stockMovements = pos
  .table(
    'stock_movements',
    {
      id: id(),
      tenantId: tenantId(),
      productId: uuid('product_id')
        .notNull()
        .references(() => products.id, { onDelete: 'restrict' }),
      batchId: uuid('batch_id')
        .notNull()
        .references(() => stockBatches.id, { onDelete: 'restrict' }),
      delta: integer('delta').notNull(),
      reason: text('reason', { enum: STOCK_REASONS }).notNull(),
      refId: uuid('ref_id'),
      actorId: uuid('actor_id').notNull(),
      createdAt: createdAt(),
    },
    (t) => [
      index('stock_movements_product_idx').on(t.tenantId, t.productId),
      index('stock_movements_ref_idx').on(t.refId),
      check('stock_movements_delta_ck', sql`${t.delta} <> 0`),
      check(
        'stock_movements_reason_ck',
        sql`${t.reason} in ('opening', 'sale', 'sale_void', 'purchase', 'opname', 'purchase_return', 'purchase_return_reversal', 'production', 'production_use', 'write_off')`,
      ),
    ],
  )
  .enableRLS();

/** a6-07: why units left the shelf without a sale or a stock count ("Kurangi stok"). */
export const WRITE_OFF_REASONS = [
  'damaged',
  'lost',
  'expired',
  'own_use',
] as const;
export type WriteOffReason = (typeof WRITE_OFF_REASONS)[number];
export const WRITE_OFF_REASON_LABELS: Record<WriteOffReason, string> = {
  damaged: 'Rusak',
  lost: 'Hilang',
  expired: 'Kedaluwarsa',
  own_use: 'Dipakai sendiri',
};

// a6-07: one write-off of one product. Its units leave FIFO as `write_off` movements (ref_id = this row) and their
// batch cost counts in "Susut stok". Append only: a mistake is corrected by a stock count or a purchase.
export const stockWriteOffs = pos
  .table(
    'stock_write_offs',
    {
      id: id(),
      tenantId: tenantId(),
      productId: uuid('product_id')
        .notNull()
        .references(() => products.id, { onDelete: 'restrict' }),
      qty: integer('qty').notNull(),
      reason: text('reason', { enum: WRITE_OFF_REASONS }).notNull(),
      note: text('note'),
      // The batch cost of the units taken out, integer rupiah.
      costTotal: rupiah('cost_total').notNull(),
      actorId: uuid('actor_id').notNull(),
      idempotencyKey: text('idempotency_key').notNull(),
      requestHash: text('request_hash').notNull(),
      createdAt: createdAt(),
    },
    (t) => [
      unique().on(t.tenantId, t.id),
      uniqueIndex('stock_write_offs_key_uq').on(t.tenantId, t.idempotencyKey),
      index('stock_write_offs_tenant_time_idx').on(t.tenantId, t.createdAt),
      check('stock_write_offs_qty_ck', sql`${t.qty} > 0`),
      check('stock_write_offs_cost_ck', sql`${t.costTotal} >= 0`),
      check(
        'stock_write_offs_reason_ck',
        sql`${t.reason} in ('damaged', 'lost', 'expired', 'own_use')`,
      ),
    ],
  )
  .enableRLS();
