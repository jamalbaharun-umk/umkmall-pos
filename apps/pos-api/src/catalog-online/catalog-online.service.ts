import { createHmac } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { recordAudit } from '../audit/record';
import { codedError } from '../common/validation';
import { CatalogService } from '../catalog/catalog.service';
import { loadEnv } from '../config';
import { type Db, InjectDb } from '../db/db.module';
import { STOCKED_TYPES } from '../db/schema';
import { HoldsService } from '../holds/holds.controller';
import { isUniqueViolation } from '../staff/http';
import type { PosSession } from '../tenancy/session';
import {
  MAX_LINE_QTY,
  MAX_ORDER_LINES,
  MAX_PENDING_ORDERS,
  ORDER_TTL_HOURS,
  ORDERS_PER_ADDRESS_HOUR,
  STORE_ORDERS_HOUR,
  orderCode,
  slugOf,
  waNumber,
  waitedMinutes,
} from './rules';

type Row = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0);

export const Slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{2,40}$/);

export const PublicQuery = z.object({
  q: z.string().trim().max(60).default(''),
  category: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  perPage: z.coerce.number().int().min(10).max(50).default(20),
});

export const OrderInput = z
  .object({
    name: z.string().trim().min(1).max(60),
    delivery: z.boolean(),
    note: z.string().trim().max(200).default(''),
    lines: z
      .array(
        z
          .object({
            productId: z.string().uuid(),
            qty: z.number().int().min(1).max(MAX_LINE_QTY),
          })
          .strict(),
      )
      .min(1)
      .max(MAX_ORDER_LINES),
  })
  .strict();

export const SettingsInput = z
  .object({
    enabled: z.boolean(),
    waPhone: z.string().trim().max(30).nullable(),
    delivery: z.boolean(),
    showOutOfStock: z.boolean(),
  })
  .strict();

export const RejectInput = z
  .object({
    reason: z.enum(['out_of_stock', 'no_chat', 'other']),
    note: z.string().trim().max(200).default(''),
  })
  .strict()
  .refine((r) => r.reason !== 'other' || r.note.length > 0, {
    path: ['note'],
    message: 'Tulis alasannya.',
  });

export const RejectAllInput = z
  .object({
    reason: z.enum(['out_of_stock', 'no_chat', 'other']),
    note: z.string().trim().max(200).default(''),
  })
  .strict()
  .refine((r) => r.reason !== 'other' || r.note.length > 0, {
    path: ['note'],
    message: 'Tulis alasannya.',
  });

export const ListQuery = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  perPage: z.coerce.number().int().min(10).max(50).default(20),
});

const STOCKED = sql.join(
  STOCKED_TYPES.map((t) => sql`${t}`),
  sql`, `,
);
/** "Siap tampil" (V3-13) in raw SQL over `p`: chosen, active, sold, priced, not deleted. */
const READY = sql`p.storefront and p.is_active and p.type <> 'ingredient' and p.selling_price > 0 and p.deleted_at is null`;

/**
 * G2b "Katalog online" (plan 2026-12-15-006, design 88). The public side reads a store by its page address only, and
 * shows only "Siap tampil" products with name, price, photo and (if the owner allows) "Habis": never cost, stock
 * counts, customers or totals. An order is an estimate waiting for the store; accepting it makes a held cart that the
 * till prices again when paid.
 */
@Injectable()
export class CatalogOnlineService implements OnModuleInit, OnModuleDestroy {
  private readonly env = loadEnv();
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectDb() private readonly db: Db,
    private readonly holds: HoldsService,
    private readonly catalog: CatalogService,
  ) {}

  onModuleInit() {
    const every = this.env.POS_CATALOG_SWEEP_INTERVAL_SECONDS;
    if (every > 0) {
      this.timer = setInterval(
        () => void this.sweep().catch(() => undefined),
        every * 1000,
      );
      this.timer.unref();
    }
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Deletes every store's orders past their 24 hours (the buyer's name and note go with them). Answers the count. */
  async sweep(): Promise<number> {
    const gone = await this.rows(
      sql`delete from pos.catalog_orders where expires_at < now() returning id`,
    );
    return gone.length;
  }

  private rows(q: ReturnType<typeof sql>) {
    return this.db.execute(q) as unknown as Promise<Row[]>;
  }

  /** The store behind a page address, open or closed; null when no store has it. */
  private async storeOf(slug: string) {
    const [r] = await this.rows(sql`
      select c.tenant_id, c.enabled, c.wa_phone, c.delivery, c.show_out_of_stock, p.name, p.address
        from pos.catalog_settings c
        left join pos.store_profiles p on p.tenant_id = c.tenant_id
       where c.slug = ${slug}`);
    if (!r) return null;
    return {
      tenantId: r.tenant_id as string,
      enabled: r.enabled as boolean,
      waPhone: waNumber(r.wa_phone as string | null),
      delivery: r.delivery as boolean,
      showOut: r.show_out_of_stock as boolean,
      name: (r.name as string | null) ?? 'Toko',
      address: (r.address as string | null) ?? '',
    };
  }

  private async openStore(slug: string) {
    const store = await this.storeOf(slug);
    if (!store) throw new NotFoundException({ code: 'not_found' });
    if (!store.enabled || !store.waPhone)
      throw new NotFoundException({
        code: 'catalog_closed',
        message: 'Katalog toko ini sedang tidak dibuka.',
      });
    return store;
  }

  /** On hand of a stocked product (sum of its batches); other types never run out. */
  private onHand = sql`case when p.type in (${STOCKED}) then coalesce((select sum(b.qty_remaining) from pos.stock_batches b
      where b.tenant_id = p.tenant_id and b.product_id = p.id), 0) else 1 end`;

  async page(slug: string, q: z.infer<typeof PublicQuery>) {
    const store = await this.storeOf(slug);
    if (!store) throw new NotFoundException({ code: 'not_found' });
    if (!store.enabled || !store.waPhone) return { state: 'closed' as const };
    const t = store.tenantId;
    const like = `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const visible = sql`p.tenant_id = ${t} and ${READY}
      and (${q.q} = '' or p.name ilike ${like})
      and (${q.category ?? null}::uuid is null or p.category_id = ${q.category ?? null}::uuid)
      and (${store.showOut} or ${this.onHand} > 0)`;
    const [count] = await this.rows(
      sql`select count(*)::int as n from pos.products p where ${visible}`,
    );
    const rows = await this.rows(sql`
      select p.id, p.name, p.selling_price, p.category_id, ${this.onHand} as on_hand,
             exists (select 1 from pos.product_images i where i.tenant_id = p.tenant_id and i.product_id = p.id) as has_image
        from pos.products p
       where ${visible}
       order by p.name, p.id
       limit ${q.perPage} offset ${(q.page - 1) * q.perPage}`);
    const categories = await this.rows(sql`
      select c.id, c.name from pos.categories c
       where c.tenant_id = ${t} and c.deleted_at is null and exists (select 1 from pos.products p where p.category_id = c.id and ${READY}
             and p.tenant_id = ${t})
       order by c.name`);
    return {
      state: 'open' as const,
      store: {
        name: store.name,
        address: store.address,
        delivery: store.delivery,
        waPhone: store.waPhone,
      },
      categories: categories.map((c) => ({
        id: c.id as string,
        name: c.name as string,
      })),
      total: n(count?.n),
      products: rows.map((r) => ({
        id: r.id as string,
        name: r.name as string,
        price: n(r.selling_price),
        categoryId: (r.category_id as string | null) ?? null,
        out: n(r.on_hand) <= 0,
        hasImage: r.has_image === true,
      })),
    };
  }

  /** The first photo of a product on an open page. */
  async image(slug: string, productId: string) {
    const store = await this.openStore(slug);
    const [r] = await this.rows(sql`
      select i.id from pos.product_images i join pos.products p on p.tenant_id = i.tenant_id and p.id = i.product_id
       where i.tenant_id = ${store.tenantId} and i.product_id = ${productId} and ${READY}
       order by i.created_at, i.id limit 1`);
    if (!r) throw new NotFoundException();
    return this.catalog.getImage(store.tenantId, productId, r.id as string);
  }

  private hashOf(address: string) {
    return createHmac('sha256', this.env.POS_SESSION_SECRET)
      .update(`catalog-order:${address}`)
      .digest('hex')
      .slice(0, 32);
  }

  /**
   * Runs the order's insert only while the store is under its caps: per address an hour, per store an hour, and
   * pending at once. Counted and inserted under one advisory lock per store, so two buyers at once cannot both pass.
   */
  private capped(
    tenantId: string,
    addressHash: string,
    insert: ReturnType<typeof sql>,
  ) {
    return this.db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('pos.catalog_orders'), hashtext(${tenantId}))`,
      );
      await tx.execute(
        sql`delete from pos.catalog_orders where tenant_id = ${tenantId} and expires_at < now()`,
      );
      const [load] = (await tx.execute(sql`
        select count(*) filter (where status = 'pending')::int as pending,
               count(*) filter (where created_at > now() - interval '1 hour')::int as hour,
               count(*) filter (where address_hash = ${addressHash} and created_at > now() - interval '1 hour')::int as mine
          from pos.catalog_orders where tenant_id = ${tenantId}`)) as unknown as Row[];
      if (n(load?.mine) >= ORDERS_PER_ADDRESS_HOUR)
        throw new ConflictException({
          code: 'too_many_orders',
          message:
            'Terlalu banyak pesanan dari jaringan ini dalam satu jam. Coba lagi nanti, atau hubungi toko langsung.',
        });
      if (
        n(load?.hour) >= STORE_ORDERS_HOUR ||
        n(load?.pending) >= MAX_PENDING_ORDERS
      )
        throw new ConflictException({
          code: 'store_busy',
          message:
            'Toko sedang menerima banyak pesanan. Coba lagi nanti, atau hubungi toko langsung.',
        });
      return await tx.execute(insert);
    });
  }

  /** A buyer's order: priced by the server from today's prices, kept 24 hours, answered with its code. */
  async order(
    slug: string,
    input: z.infer<typeof OrderInput>,
    address: string,
  ) {
    const store = await this.openStore(slug);
    if (input.delivery && !store.delivery)
      throw codedError(
        'NO_DELIVERY',
        'delivery',
        'Toko ini belum menerima pesanan diantar.',
      );
    const t = store.tenantId;
    const addressHash = this.hashOf(address);

    const ids = [...new Set(input.lines.map((l) => l.productId))];
    const found = await this.rows(sql`
      select p.id, p.name, p.selling_price, ${this.onHand} as on_hand from pos.products p
       where p.tenant_id = ${t} and ${READY}
         and p.id in (${sql.join(
           ids.map((id) => sql`${id}::uuid`),
           sql`, `,
         )})`);
    const byId = new Map(found.map((r) => [r.id as string, r]));
    const missing = ids.filter(
      (id) => !byId.has(id) || n(byId.get(id)?.on_hand) <= 0,
    );
    if (missing.length > 0)
      throw new ConflictException({
        code: 'product_unavailable',
        message:
          'Ada barang yang baru saja habis atau tidak dijual lagi. Hapus dari pesanan, lalu kirim lagi.',
        productIds: missing,
      });
    const merged = new Map<string, number>();
    for (const l of input.lines)
      merged.set(l.productId, (merged.get(l.productId) ?? 0) + l.qty);
    const lines = [...merged].map(([productId, qty]) => {
      const p = byId.get(productId)!;
      const price = n(p.selling_price);
      return {
        productId,
        name: p.name as string,
        qty: Math.min(qty, MAX_LINE_QTY),
        price,
        total: price * Math.min(qty, MAX_LINE_QTY),
      };
    });
    const total = lines.reduce((a, l) => a + l.total, 0);
    const itemCount = lines.reduce((a, l) => a + l.qty, 0);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = orderCode();
      try {
        const [row] = await this.capped(
          t,
          addressHash,
          sql`
          insert into pos.catalog_orders
            (tenant_id, code, buyer_name, delivery, note, lines, item_count, total, address_hash, expires_at)
          values (${t}, ${code}, ${input.name}, ${input.delivery}, ${input.note},
                  ${JSON.stringify(lines.map(({ productId, qty, price }) => ({ productId, qty, price })))}::jsonb,
                  ${itemCount}, ${total}, ${addressHash}, now() + make_interval(hours => ${ORDER_TTL_HOURS}))
          returning code, expires_at`,
        );
        return {
          code: row.code as string,
          expiresAt: new Date(row.expires_at as string).toISOString(),
          waPhone: store.waPhone,
          storeName: store.name,
          lines: lines.map(({ name, qty, price, total: lt }) => ({
            name,
            qty,
            price,
            total: lt,
          })),
          total,
        };
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
      }
    }
    throw new ConflictException({
      code: 'try_again',
      message: 'Coba lagi sebentar lagi.',
    });
  }

  // ---------- the store's side ----------

  async settings(tenantId: string) {
    const [r] = await this.rows(sql`
      select enabled, slug, wa_phone, delivery, show_out_of_stock from pos.catalog_settings where tenant_id = ${tenantId}`);
    const [ready] = await this.rows(
      sql`select count(*)::int as n from pos.products p where p.tenant_id = ${tenantId} and ${READY}`,
    );
    const [profile] = await this.rows(
      sql`select phone from pos.store_profiles where tenant_id = ${tenantId}`,
    );
    return {
      enabled: (r?.enabled as boolean | undefined) ?? false,
      slug: (r?.slug as string | undefined) ?? null,
      waPhone:
        (r?.wa_phone as string | null | undefined) ??
        (profile?.phone as string | null | undefined) ??
        null,
      delivery: (r?.delivery as boolean | undefined) ?? true,
      showOutOfStock: (r?.show_out_of_stock as boolean | undefined) ?? true,
      readyProducts: n(ready?.n),
    };
  }

  async save(s: PosSession, input: z.infer<typeof SettingsInput>) {
    const phone = input.waPhone ? waNumber(input.waPhone) : null;
    if (input.waPhone && !phone)
      throw codedError(
        'WA_PHONE_INVALID',
        'waPhone',
        'Isi nomor WhatsApp, misalnya 0812-3456-7890.',
      );
    if (input.enabled && !phone)
      throw codedError(
        'WA_PHONE_REQUIRED',
        'waPhone',
        'Isi nomor WhatsApp toko dulu supaya pembeli bisa mengirim pesanan.',
      );
    const [profile] = await this.rows(
      sql`select name from pos.store_profiles where tenant_id = ${s.tenantId}`,
    );
    const base = slugOf((profile?.name as string | undefined) ?? 'Toko');
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const slug =
        attempt === 0
          ? base
          : `${base}-${Math.floor(1000 + Math.random() * 9000)}`;
      try {
        await this.db.transaction(async (tx) => {
          await tx.execute(sql`
            insert into pos.catalog_settings (tenant_id, enabled, slug, wa_phone, delivery, show_out_of_stock)
            values (${s.tenantId}, ${input.enabled}, ${slug}, ${phone}, ${input.delivery}, ${input.showOutOfStock})
            on conflict (tenant_id) do update set enabled = excluded.enabled, wa_phone = excluded.wa_phone,
              delivery = excluded.delivery, show_out_of_stock = excluded.show_out_of_stock, updated_at = now()`);
          await recordAudit(tx, s, 'catalog_settings_change', {
            details: {
              enabled: input.enabled,
              delivery: input.delivery,
              showOutOfStock: input.showOutOfStock,
            },
          });
        });
        return this.settings(s.tenantId);
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
      }
    }
    throw new ConflictException({
      code: 'try_again',
      message: 'Coba lagi sebentar lagi.',
    });
  }

  private async view(tenantId: string, r: Row) {
    const raw = r.lines as { productId: string; qty: number; price: number }[];
    const now = await this.rows(sql`
      select p.id, p.name, p.selling_price from pos.products p
       where p.tenant_id = ${tenantId} and p.deleted_at is null
         and p.id in (${sql.join(
           raw.map((l) => sql`${l.productId}::uuid`),
           sql`, `,
         )})`);
    const byId = new Map(now.map((p) => [p.id as string, p]));
    return {
      id: r.id as string,
      code: r.code as string,
      buyerName: r.buyer_name as string,
      delivery: r.delivery as boolean,
      note: r.note as string,
      total: n(r.total),
      createdAt: new Date(r.created_at as string).toISOString(),
      waitedMinutes: waitedMinutes(
        new Date(r.created_at as string),
        new Date(),
      ),
      lines: raw.map((l) => {
        const p = byId.get(l.productId);
        return {
          productId: l.productId,
          name: (p?.name as string | undefined) ?? 'Barang sudah dihapus',
          qty: l.qty,
          price: l.price,
          priceNow: p ? n(p.selling_price) : null,
        };
      }),
    };
  }

  async list(tenantId: string, q: z.infer<typeof ListQuery>) {
    await this.db.execute(
      sql`delete from pos.catalog_orders where tenant_id = ${tenantId} and expires_at < now()`,
    );
    const live = sql`tenant_id = ${tenantId} and status = 'pending' and expires_at > now()`;
    const [count] = await this.rows(
      sql`select count(*)::int as n from pos.catalog_orders where ${live}`,
    );
    const rows = await this.rows(sql`
      select * from pos.catalog_orders where ${live}
       order by created_at, id limit ${q.perPage} offset ${(q.page - 1) * q.perPage}`);
    const [settings] = await this.rows(
      sql`select wa_phone from pos.catalog_settings where tenant_id = ${tenantId}`,
    );
    return {
      total: n(count?.n),
      waPhone: (settings?.wa_phone as string | null | undefined) ?? null,
      rows: await Promise.all(rows.map((r) => this.view(tenantId, r))),
    };
  }

  async count(tenantId: string) {
    const [r] = await this.rows(sql`
      select count(*)::int as n from pos.catalog_orders
       where tenant_id = ${tenantId} and status = 'pending' and expires_at > now()`);
    return { pending: n(r?.n) };
  }

  private async pending(tenantId: string, id: string) {
    const [r] = await this.rows(sql`
      select * from pos.catalog_orders where tenant_id = ${tenantId} and id = ${id}`);
    if (!r)
      throw new NotFoundException({ message: 'Pesanan tidak ditemukan.' });
    return r;
  }

  /** "Kode cocok": the order becomes a held cart (keyed by the order, so a repeat answers the same hold). */
  async accept(s: PosSession, id: string) {
    const r = await this.pending(s.tenantId, id);
    if (r.status === 'accepted' && r.hold_id)
      return { holdId: r.hold_id as string, code: r.code as string };
    if (
      r.status !== 'pending' ||
      new Date(r.expires_at as string) <= new Date()
    )
      throw new ConflictException({
        code: 'order_closed',
        message: 'Pesanan ini sudah diterima, ditolak, atau lewat 24 jam.',
      });
    // A product deleted since the order is left out of the cart (the screen says so); none left, nothing to hold.
    const asked = r.lines as { productId: string; qty: number }[];
    const alive = new Set(
      (
        await this.rows(sql`
          select p.id from pos.products p where p.tenant_id = ${s.tenantId} and p.deleted_at is null
             and p.id in (${sql.join(
               asked.map((l) => sql`${l.productId}::uuid`),
               sql`, `,
             )})`)
      ).map((p) => p.id as string),
    );
    const lines = asked
      .filter((l) => alive.has(l.productId))
      .map((l) => ({ productId: l.productId, qty: l.qty }));
    if (lines.length === 0)
      throw new ConflictException({
        code: 'order_products_gone',
        message:
          'Semua barang pesanan ini sudah tidak dijual. Tolak pesanan dan kabari pembeli.',
      });
    const note =
      `Pesanan katalog ${r.code as string}: ${r.buyer_name as string}${r.delivery ? ', diantar' : ''}`.slice(
        0,
        200,
      );
    const hold = await this.holds.create(
      s,
      { lines, note, discounts: {} },
      `catalog-order:${id}`,
    );
    const won = await this.db.transaction(async (tx) => {
      const done = (await tx.execute(sql`
        update pos.catalog_orders set status = 'accepted', hold_id = ${hold.id}, decided_at = now(), decided_by = ${s.actorId}
         where tenant_id = ${s.tenantId} and id = ${id} and status = 'pending' returning id`)) as unknown as Row[];
      if (done.length === 0) return false;
      await recordAudit(tx, s, 'catalog_order_accept', {
        target: { type: 'catalog_order', id },
        details: { holdId: hold.id, items: n(r.item_count) },
      });
      return true;
    });
    if (!won) {
      const again = await this.pending(s.tenantId, id);
      if (again.status === 'accepted' && again.hold_id === hold.id)
        return { holdId: hold.id, code: r.code as string };
      await this.holds.remove(s.tenantId, hold.id).catch(() => undefined);
      throw new ConflictException({
        code: 'order_closed',
        message: 'Pesanan ini sudah diterima, ditolak, atau lewat 24 jam.',
      });
    }
    return { holdId: hold.id, holdNumber: hold.number, code: r.code as string };
  }

  async reject(s: PosSession, id: string, input: z.infer<typeof RejectInput>) {
    await this.pending(s.tenantId, id);
    await this.db.transaction(async (tx) => {
      const done = (await tx.execute(sql`
        update pos.catalog_orders set status = 'rejected', reject_reason = ${input.reason}, decided_at = now(),
               decided_by = ${s.actorId}
         where tenant_id = ${s.tenantId} and id = ${id} and status = 'pending' returning id`)) as unknown as Row[];
      if (done.length === 0)
        throw new ConflictException({
          code: 'order_closed',
          message: 'Pesanan ini sudah diterima, ditolak, atau lewat 24 jam.',
        });
      await recordAudit(tx, s, 'catalog_order_reject', {
        target: { type: 'catalog_order', id },
        details: { reason: input.reason },
      });
    });
    return { ok: true };
  }

  /** "Tolak semua": every pending order at once (junk that fills the list), one audit row with the count. */
  async rejectAll(s: PosSession, input: z.infer<typeof RejectAllInput>) {
    return this.db.transaction(async (tx) => {
      const done = (await tx.execute(sql`
        update pos.catalog_orders set status = 'rejected', reject_reason = ${input.reason}, decided_at = now(),
               decided_by = ${s.actorId}
         where tenant_id = ${s.tenantId} and status = 'pending' and expires_at > now() returning id`)) as unknown as Row[];
      if (done.length > 0)
        await recordAudit(tx, s, 'catalog_order_reject', {
          details: { reason: input.reason, count: done.length },
        });
      return { rejected: done.length };
    });
  }
}
