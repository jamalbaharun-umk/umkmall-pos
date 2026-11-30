import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  integer,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, pos, rupiah, updatedAt } from './_base';
import { products } from './catalog';
import { tenants } from './tenants';

// U6 stock in (ported from Lakasir suppliers/purchasings/stock_opnames). Stock itself lives in the
// stock module (U3); these tables only record documents and call it on approval.
// Actor columns hold the session's actorId (UMKMall user id for owners, staff id for cashiers): no FK.

const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'restrict' });

export const suppliers = pos
  .table(
    'suppliers',
    {
      id: id(),
      tenantId: tenantId(),
      name: text('name').notNull(),
      phone: text('phone'),
      address: text('address'),
      deletedAt: timestamp('deleted_at', { withTimezone: true }),
      createdAt: createdAt(),
      updatedAt: updatedAt(),
    },
    (t) => [index('suppliers_tenant_idx').on(t.tenantId)],
  )
  .enableRLS();

export const PURCHASE_STATUSES = ['draft', 'approved', 'cancelled'] as const;

export const purchaseOrders = pos
  .table(
    'purchase_orders',
    {
      id: id(),
      tenantId: tenantId(),
      supplierId: uuid('supplier_id')
        .notNull()
        .references(() => suppliers.id, { onDelete: 'restrict' }),
      status: text('status', { enum: PURCHASE_STATUSES })
        .notNull()
        .default('draft'),
      paymentMethod: text('payment_method'),
      note: text('note'),
      // Σ qty × unit cost of the lines, computed by the server.
      total: rupiah('total').notNull().default(0),
      // UMK-1970: the store's n-th purchase ("PB-0012"), given at creation; the migration numbered older ones.
      number: integer('number'),
      // UMK-1970: when the supplier wants the money (store calendar day); optional, never late without it.
      dueDate: date('due_date', { mode: 'string' }),
      // UMK-2070: a purchase made and received in one step (POST /purchasing/stock-in) carries its request's
      // Idempotency-Key and the request's fingerprint, so a retry answers the first purchase and stock comes in once.
      idempotencyKey: text('idempotency_key'),
      requestHash: text('request_hash'),
      createdBy: uuid('created_by').notNull(),
      approvedBy: uuid('approved_by'),
      approvedAt: timestamp('approved_at', { withTimezone: true }),
      createdAt: createdAt(),
      updatedAt: updatedAt(),
    },
    (t) => [
      index('purchase_orders_tenant_idx').on(t.tenantId, t.createdAt),
      uniqueIndex('purchase_orders_tenant_number_uq').on(t.tenantId, t.number),
      uniqueIndex('purchase_orders_tenant_key_uq').on(
        t.tenantId,
        t.idempotencyKey,
      ),
      check(
        'purchase_orders_status_ck',
        sql`${t.status} in ('draft', 'approved', 'cancelled')`,
      ),
      check('purchase_orders_total_ck', sql`${t.total} >= 0`),
    ],
  )
  .enableRLS();

export const purchaseOrderLines = pos
  .table(
    'purchase_order_lines',
    {
      id: id(),
      tenantId: tenantId(),
      orderId: uuid('order_id')
        .notNull()
        .references(() => purchaseOrders.id, { onDelete: 'cascade' }),
      productId: uuid('product_id')
        .notNull()
        .references(() => products.id, { onDelete: 'restrict' }),
      qty: integer('qty').notNull(),
      unitCost: rupiah('unit_cost').notNull(),
      // UMK-2087: copied onto the stock batch when the purchase is approved.
      expiresAt: date('expires_at', { mode: 'string' }),
      // Feature 61 (UMK-2164): a line bought per a product unit ("Dus (40 pcs)"), snapshotted like a sale line.
      // `qty` is then unitCount × unitQty base units and `unitCost` the unit price per base unit rounded UP; the
      // line's money is unitCount × unitPrice, the invoice's figure, never qty × unitCost.
      unitName: text('unit_name'),
      unitQty: integer('unit_qty'),
      unitCount: integer('unit_count'),
      unitPrice: rupiah('unit_price'),
    },
    (t) => [
      index('purchase_order_lines_order_idx').on(t.orderId),
      check(
        'purchase_order_lines_ck',
        sql`${t.qty} > 0 and ${t.unitCost} >= 0`,
      ),
      check(
        'purchase_order_lines_unit_ck',
        sql`(${t.unitName} is null and ${t.unitQty} is null and ${t.unitCount} is null and ${t.unitPrice} is null)
          or (${t.unitName} is not null and ${t.unitQty} >= 2 and ${t.unitCount} > 0 and ${t.unitPrice} >= 0
              and ${t.qty} = ${t.unitCount} * ${t.unitQty})`,
      ),
    ],
  )
  .enableRLS();

export const OPNAME_STATUSES = ['draft', 'approved'] as const;

export const stockOpnames = pos
  .table(
    'stock_opnames',
    {
      id: id(),
      tenantId: tenantId(),
      status: text('status', { enum: OPNAME_STATUSES })
        .notNull()
        .default('draft'),
      note: text('note'),
      createdBy: uuid('created_by').notNull(),
      approvedBy: uuid('approved_by'),
      approvedAt: timestamp('approved_at', { withTimezone: true }),
      createdAt: createdAt(),
      updatedAt: updatedAt(),
    },
    (t) => [
      index('stock_opnames_tenant_idx').on(t.tenantId, t.createdAt),
      check(
        'stock_opnames_status_ck',
        sql`${t.status} in ('draft', 'approved')`,
      ),
    ],
  )
  .enableRLS();

export const stockOpnameLines = pos
  .table(
    'stock_opname_lines',
    {
      id: id(),
      tenantId: tenantId(),
      opnameId: uuid('opname_id')
        .notNull()
        .references(() => stockOpnames.id, { onDelete: 'cascade' }),
      productId: uuid('product_id')
        .notNull()
        .references(() => products.id, { onDelete: 'restrict' }),
      countedQty: integer('counted_qty').notNull(),
      // onHand when the line was saved; the adjustment is counted − system.
      systemQty: integer('system_qty').notNull(),
      reason: text('reason'),
    },
    (t) => [
      uniqueIndex('stock_opname_lines_product_uq').on(t.opnameId, t.productId),
      check('stock_opname_lines_ck', sql`${t.countedQty} >= 0`),
    ],
  )
  .enableRLS();
