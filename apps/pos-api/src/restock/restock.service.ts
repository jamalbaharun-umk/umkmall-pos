import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { pageOf } from '../common/paging';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import { suggest, USAGE_WINDOW_DAYS } from './suggest';

// G1a "Daftar belanja" (plan 2026-12-15-001): what to buy, grouped by the supplier the store last bought each
// product from. Read only: the list is computed on every request, and the store turns a group into a draft
// purchase through POST /purchasing/orders (the one purchase path, so stock, cost and supplier debt stay as
// they are). Every query filters the session's tenant.

/** How far back a purchase from another supplier counts as a price to compare against. */
export const COMPARE_WINDOW_DAYS = 180;
/** A draft purchase this young is shown on its supplier's group (QA G1a-05: a reload must not lead to a second order). */
export const OPEN_DRAFT_DAYS = 14;

export const RestockQuery = z
  .object({
    days: z.coerce.number().int().min(1).max(60).default(7),
    page: z.coerce.number().int().min(1).default(1),
    perPage: z.coerce.number().int().min(1).max(50).default(10),
  })
  .strict();
export type RestockQuery = z.infer<typeof RestockQuery>;

export type RestockRow = {
  productId: string;
  name: string;
  sku: string;
  /** The product's base unit ("PCS", "botol"). */
  unit: string;
  onHand: number;
  threshold: number;
  /** Base units used in the last 7 days, net of voids (sales and recipe use). */
  usedWeek: number;
  status: 'out' | 'low';
  supplierId: string | null;
  /** The unit the store last bought it in, to order the same way; null = per base unit. */
  buyUnit: { id: string | null; name: string; qty: number } | null;
  /** Buying units to order (dus when bought per dus). */
  suggestedCount: number;
  /** The same in base units. */
  suggestedBaseQty: number;
  /** Price of one buying unit at the last purchase (or the product's cost price), null when unknown. */
  lastPrice: number | null;
  /** Where lastPrice comes from: the last approved purchase, or the product's cost price when never bought. */
  priceSource: 'purchase' | 'cost' | null;
  /** suggestedCount × lastPrice, null when the price is unknown. */
  estimate: number | null;
  /** A cheaper price per base unit paid to another supplier in the last COMPARE_WINDOW_DAYS days. */
  cheaper: {
    supplierId: string;
    supplierName: string;
    unitCost: number;
  } | null;
};

/** One supplier's share of the list, the unit a page is made of: a group is never split across pages. */
export type RestockGroup = {
  supplierId: string | null;
  name: string | null;
  phone: string | null;
  /** The newest draft purchase for this supplier from the last OPEN_DRAFT_DAYS days, so a reload never hides it. */
  openDraft: { id: string; number: number | null; createdAt: string } | null;
  products: number;
  /** Σ estimate of the rows; rows without a price add nothing. */
  estimate: number;
  rows: RestockRow[];
};

type Row = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0);

@Injectable()
export class RestockService {
  constructor(@InjectDb() private readonly db: Db) {}

  async list(tenantId: string, q: RestockQuery) {
    const rows = [
      ...(await this.db.execute(sql`
      with stocked as (
        select p.id, p.name, p.sku, p.unit, p.low_stock_threshold as threshold, p.cost_price,
               (select coalesce(sum(b.qty_remaining), 0) from pos.stock_batches b
                 where b.tenant_id = p.tenant_id and b.product_id = p.id) as on_hand
          from pos.products p
         where p.tenant_id = ${tenantId} and p.deleted_at is null and p.is_active
           and p.type in ('product', 'ingredient')
      ),
      used as (
        select m.product_id,
               -sum(m.delta) as used,
               -sum(m.delta) filter (where m.created_at >= now() - interval '7 days') as used_week
          from pos.stock_movements m
         where m.tenant_id = ${tenantId} and m.reason in ('sale', 'sale_void', 'production_use')
           and m.created_at >= now() - make_interval(days => ${USAGE_WINDOW_DAYS})
         group by m.product_id
      )
      select s.*, coalesce(u.used, 0) as used, coalesce(u.used_week, 0) as used_week,
             last.supplier_id, last.unit_name, last.unit_qty, last.unit_price, last.unit_cost,
             (select pu.id from pos.product_units pu
               where pu.tenant_id = ${tenantId} and pu.product_id = s.id
                 and lower(pu.name) = lower(last.unit_name) and pu.unit_qty = last.unit_qty
               limit 1) as unit_id,
             cheap.supplier_id as cheap_supplier_id, cheap.name as cheap_supplier_name,
             cheap.unit_cost as cheap_unit_cost
        from stocked s
        left join used u on u.product_id = s.id
        left join lateral (
          select o.supplier_id, l.unit_name, l.unit_qty, l.unit_price, l.unit_cost
            from pos.purchase_order_lines l
            join pos.purchase_orders o on o.tenant_id = l.tenant_id and o.id = l.order_id
           where l.tenant_id = ${tenantId} and l.product_id = s.id and o.status = 'approved'
           order by o.approved_at desc nulls last, o.created_at desc, l.id
           limit 1
        ) last on true
        left join lateral (
          select o.supplier_id, sup.name, l.unit_cost
            from pos.purchase_order_lines l
            join pos.purchase_orders o on o.tenant_id = l.tenant_id and o.id = l.order_id
            join pos.suppliers sup on sup.tenant_id = o.tenant_id and sup.id = o.supplier_id
           where l.tenant_id = ${tenantId} and l.product_id = s.id and o.status = 'approved'
             and sup.deleted_at is null
             and o.supplier_id is distinct from last.supplier_id
             and o.approved_at >= now() - make_interval(days => ${COMPARE_WINDOW_DAYS})
             and l.unit_cost < last.unit_cost
           order by l.unit_cost, o.approved_at desc
           limit 1
        ) cheap on true`)),
    ] as Row[];

    const supplierIds = [
      ...new Set(
        rows.map((r) => r.supplier_id as string | null).filter(Boolean),
      ),
    ] as string[];
    const supplierRows = supplierIds.length
      ? ([
          ...(await this.db.execute(sql`
          select id, name, phone, deleted_at from pos.suppliers
           where tenant_id = ${tenantId} and id in (${sql.join(
             supplierIds.map((id) => sql`${id}::uuid`),
             sql`, `,
           )})`)),
        ] as Row[])
      : [];
    // A supplier deleted since the last purchase cannot take an order: its products show as "Belum punya pemasok".
    const suppliers = new Map(
      supplierRows
        .filter((r) => r.deleted_at === null)
        .map((r) => [
          r.id as string,
          { name: r.name as string, phone: (r.phone as string | null) ?? null },
        ]),
    );

    const list: (RestockRow & { supplierName: string | null })[] = [];
    for (const r of rows) {
      const supplierId =
        r.supplier_id && suppliers.has(r.supplier_id as string)
          ? (r.supplier_id as string)
          : null;
      const perUnit = supplierId && r.unit_qty !== null && n(r.unit_qty) >= 2;
      const unitQty = perUnit ? n(r.unit_qty) : null;
      const s = suggest({
        onHand: n(r.on_hand),
        threshold: n(r.threshold),
        used: n(r.used),
        days: q.days,
        unitQty,
      });
      if (!s) continue;
      const lastPrice = supplierId
        ? perUnit
          ? n(r.unit_price)
          : n(r.unit_cost)
        : n(r.cost_price) > 0
          ? n(r.cost_price)
          : null;
      list.push({
        productId: r.id as string,
        name: r.name as string,
        sku: r.sku as string,
        unit: r.unit as string,
        onHand: n(r.on_hand),
        threshold: n(r.threshold),
        usedWeek: Math.max(n(r.used_week), 0),
        status: n(r.on_hand) <= 0 ? 'out' : 'low',
        supplierId,
        supplierName: supplierId ? suppliers.get(supplierId)!.name : null,
        buyUnit: perUnit
          ? {
              id: (r.unit_id as string | null) ?? null,
              name: r.unit_name as string,
              qty: unitQty!,
            }
          : null,
        suggestedCount: s.unitCount,
        suggestedBaseQty: s.baseQty,
        lastPrice,
        priceSource:
          lastPrice === null ? null : supplierId ? 'purchase' : 'cost',
        estimate: lastPrice === null ? null : lastPrice * s.unitCount,
        cheaper:
          supplierId && r.cheap_supplier_id
            ? {
                supplierId: r.cheap_supplier_id as string,
                supplierName: r.cheap_supplier_name as string,
                unitCost: n(r.cheap_unit_cost),
              }
            : null,
      });
    }

    // Grouped by supplier (by name, the ones without a supplier last), the empty shelves first in each group.
    list.sort(
      (a, b) =>
        (a.supplierName === null ? 1 : 0) - (b.supplierName === null ? 1 : 0) ||
        (a.supplierName ?? '').localeCompare(b.supplierName ?? '', 'id') ||
        (a.supplierId ?? '').localeCompare(b.supplierId ?? '') ||
        (a.status === 'out' ? 0 : 1) - (b.status === 'out' ? 0 : 1) ||
        a.name.localeCompare(b.name, 'id') ||
        a.productId.localeCompare(b.productId),
    );

    const liveSuppliers = [...suppliers.keys()];
    const drafts = new Map(
      (liveSuppliers.length
        ? ([
            ...(await this.db.execute(sql`
          select distinct on (supplier_id) supplier_id, id, number, created_at
            from pos.purchase_orders
           where tenant_id = ${tenantId} and status = 'draft'
             and created_at >= now() - make_interval(days => ${OPEN_DRAFT_DAYS})
             and supplier_id in (${sql.join(
               liveSuppliers.map((id) => sql`${id}::uuid`),
               sql`, `,
             )})
           order by supplier_id, created_at desc`)),
          ] as Row[])
        : []
      ).map((r) => [
        r.supplier_id as string,
        {
          id: r.id as string,
          number: r.number === null ? null : n(r.number),
          createdAt: new Date(r.created_at as string).toISOString(),
        },
      ]),
    );
    const groups = new Map<string | null, RestockGroup>();
    for (const { supplierName, ...row } of list) {
      const g = groups.get(row.supplierId) ?? {
        supplierId: row.supplierId,
        name: supplierName,
        phone: row.supplierId ? suppliers.get(row.supplierId)!.phone : null,
        openDraft: row.supplierId ? (drafts.get(row.supplierId) ?? null) : null,
        products: 0,
        estimate: 0,
        rows: [],
      };
      g.products += 1;
      g.estimate += row.estimate ?? 0;
      g.rows.push(row);
      groups.set(row.supplierId, g);
    }

    // A page is a few suppliers with all their rows, so "Kirim" always sends a supplier's whole order.
    const page = pageOf([...groups.values()], q.page, q.perPage);
    return {
      ...page,
      days: q.days,
      summary: {
        products: list.length,
        out: list.filter((r) => r.status === 'out').length,
        estimate: list.reduce((t, r) => t + (r.estimate ?? 0), 0),
        unpriced: list.filter((r) => r.estimate === null).length,
        suppliers: [...groups.keys()].filter((k) => k !== null).length,
        withoutSupplier: list.filter((r) => r.supplierId === null).length,
      },
    };
  }
}
