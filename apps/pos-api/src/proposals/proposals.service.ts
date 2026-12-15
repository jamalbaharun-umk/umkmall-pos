import {
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { storeDayOf, storeToday } from '../common/store-day';
import { recordAudit } from '../audit/record';
import { loadEnv } from '../config';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import { FINAL_SALE_STATUSES, PROPOSAL_KINDS } from '../db/schema';
import { RestockService } from '../restock/restock.service';
import { hasPermission } from '../staff/require-permission';
import type { PosSession } from '../tenancy/session';
import {
  COST_RISE_WINDOW_DAYS,
  DISMISS_DAYS,
  KASBON_EVERY_DAYS,
  KASBON_MIN_OVERDUE_DAYS,
  lapsed,
  PRICE_UNDO_MINUTES,
  priceProposal,
  WINBACK_EVERY_DAYS,
  WINBACK_MAX_GONE_DAYS,
} from './rules';

/** At most this many price cards at once, the largest margin gap first. */
export const MAX_PRICE_CARDS = 5;
/** At most this many customers in the win-back card. */
export const MAX_WINBACK = 20;
/** "Harga baru" shows at the till this long after a price changed. */
export const NEW_PRICE_TAG_HOURS = 24;

export const DismissInput = z
  .object({
    kind: z.enum(PROPOSAL_KINDS),
    key: z.string().regex(/^[a-z0-9:-]{1,80}$/),
  })
  .strict();
export const OutreachInput = z
  .object({ kind: z.enum(['winback', 'kasbon']), memberId: z.string().uuid() })
  .strict();
export const PriceInput = z
  .object({
    productId: z.string().uuid(),
    price: z.number().int().positive().max(1_000_000_000),
    when: z.enum(['now', 'tomorrow']),
  })
  .strict();
export const SettingsInput = z
  .object({ priceTargetPercent: z.number().int().min(1).max(90) })
  .strict();

type Row = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0);
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const FINAL = sql.join(
  FINAL_SALE_STATUSES.map((st) => sql`${st}`),
  sql`, `,
);
const tz = (tenantId: string) =>
  sql`coalesce((select timezone from pos.report_settings where tenant_id = ${tenantId}), 'Asia/Jakarta')`;

/**
 * G2a "Usulan asisten" (plan 2026-12-15-002, design 84 v2): proposals found by rules at read time (no AI, no
 * credit). What a person sees depends on their permissions: prices, old customers and buying need `reports.view`
 * (costs and customers), the kasbon card needs `receivables.manage`. Nothing is sent: a message is a wa.me link the
 * person opens, logged in `proposal_outreach` for the 30-day and weekly limits.
 */
@Injectable()
export class ProposalsService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private readonly env = loadEnv();

  constructor(
    @InjectDb() private readonly db: Db,
    private readonly restock: RestockService,
  ) {}

  onModuleInit() {
    const every = this.env.POS_PRICE_CHANGE_INTERVAL_SECONDS;
    if (every > 0) {
      this.timer = setInterval(
        () => void this.applyDue().catch(() => undefined),
        every * 1000,
      );
      this.timer.unref();
    }
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async target(tenantId: string): Promise<number> {
    const [r] = [
      ...(await this.db.execute(
        sql`select price_target_percent from pos.proposal_settings where tenant_id = ${tenantId}`,
      )),
    ] as Row[];
    return r ? n(r.price_target_percent) : 10;
  }

  async setTarget(tenantId: string, input: z.infer<typeof SettingsInput>) {
    await this.db.execute(sql`
      insert into pos.proposal_settings (tenant_id, price_target_percent)
      values (${tenantId}, ${input.priceTargetPercent})
      on conflict (tenant_id) do update set price_target_percent = excluded.price_target_percent, updated_at = now()`);
    return { priceTargetPercent: input.priceTargetPercent };
  }

  private async dismissed(tenantId: string): Promise<Set<string>> {
    const rows = [
      ...(await this.db.execute(sql`
        select kind, key from pos.proposal_dismissals where tenant_id = ${tenantId} and until > now()`)),
    ] as Row[];
    return new Set(rows.map((r) => `${r.kind as string}/${r.key as string}`));
  }

  async list(s: PosSession) {
    const seesCosts = hasPermission(s, 'reports.view');
    const seesKasbon = hasPermission(s, 'receivables.manage');
    const seesBuying = seesCosts && hasPermission(s, 'purchasing.manage');
    // Review of PR 325: the win-back card lists customers' names and phones.
    const seesCustomers = seesCosts && hasPermission(s, 'members.manage');
    const off = await this.dismissed(s.tenantId);
    const target = await this.target(s.tenantId);
    const [price, winback, kasbon, restock] = await Promise.all([
      seesCosts ? this.priceCards(s.tenantId, target, off) : [],
      seesCustomers && !off.has('winback/list')
        ? this.winback(s.tenantId)
        : null,
      seesKasbon && !off.has('kasbon/list') ? this.kasbon(s.tenantId) : null,
      seesBuying && !off.has('restock/list')
        ? this.restockCard(s.tenantId)
        : null,
    ]);
    return {
      checkedAt: new Date().toISOString(),
      priceTargetPercent: seesCosts ? target : null,
      price,
      winback: winback && winback.customers.length > 0 ? winback : null,
      kasbon: kasbon && kasbon.customers.length > 0 ? kasbon : null,
      restock: restock && restock.products > 0 ? restock : null,
    };
  }

  private async priceCards(tenantId: string, target: number, off: Set<string>) {
    const rows = [
      ...(await this.db.execute(sql`
      select p.id, p.name, p.unit, p.selling_price, last.unit_cost as cost, prev.unit_cost as previous_cost
        from pos.products p
        join lateral (
          select l.unit_cost, o.approved_at
            from pos.purchase_order_lines l
            join pos.purchase_orders o on o.tenant_id = l.tenant_id and o.id = l.order_id
           where l.tenant_id = ${tenantId} and l.product_id = p.id and o.status = 'approved'
           order by o.approved_at desc nulls last, o.created_at desc, l.id
           limit 1
        ) last on true
        join lateral (
          select l.unit_cost
            from pos.purchase_order_lines l
            join pos.purchase_orders o on o.tenant_id = l.tenant_id and o.id = l.order_id
           where l.tenant_id = ${tenantId} and l.product_id = p.id and o.status = 'approved'
             and o.approved_at < last.approved_at
             and o.approved_at >= last.approved_at - make_interval(days => ${COST_RISE_WINDOW_DAYS})
           order by o.approved_at desc, o.created_at desc, l.id
           limit 1
        ) prev on true
       where p.tenant_id = ${tenantId} and p.deleted_at is null and p.is_active
         and last.approved_at >= now() - make_interval(days => ${COST_RISE_WINDOW_DAYS})
         and not exists (select 1 from pos.price_changes c
                          where c.tenant_id = p.tenant_id and c.product_id = p.id and c.status = 'pending')`)),
    ] as Row[];
    return rows
      .map((r) => {
        const price = n(r.selling_price);
        const cost = n(r.cost);
        const p = priceProposal({
          price,
          cost,
          previousCost: n(r.previous_cost),
          targetPercent: target,
        });
        if (!p) return null;
        const key = `${r.id as string}:${p.price}`;
        if (off.has(`price/${key}`)) return null;
        return {
          key,
          productId: r.id as string,
          name: r.name as string,
          unit: r.unit as string,
          price,
          cost,
          previousCost: n(r.previous_cost),
          proposedPrice: p.price,
          marginNow: p.marginNow,
          marginNew: p.marginNew,
        };
      })
      .filter((c) => c !== null)
      .sort(
        (a, b) =>
          a.marginNow - b.marginNow || a.name.localeCompare(b.name, 'id'),
      )
      .slice(0, MAX_PRICE_CARDS);
  }

  private async winback(tenantId: string) {
    const rows = [
      ...(await this.db.execute(sql`
      select m.id, m.name, m.phone,
             array_agg(distinct (${storeDayOf(tenantId, sql`s.paid_at`)} - date '2000-01-01')) as days,
             (${storeToday(tenantId)} - date '2000-01-01') as today,
             (select max(o.created_at) from pos.proposal_outreach o
               where o.tenant_id = m.tenant_id and o.member_id = m.id and o.kind = 'winback') as last_messaged
        from pos.members m
        join pos.sales s on s.tenant_id = m.tenant_id and s.member_id = m.id
       where m.tenant_id = ${tenantId} and m.deleted_at is null
         and s.status in (${FINAL})
         and s.paid_at >= now() - make_interval(days => ${WINBACK_MAX_GONE_DAYS + 120})
       group by m.id`)),
    ] as Row[];
    const customers = rows
      .filter(
        (r) =>
          !r.last_messaged ||
          Date.now() - new Date(r.last_messaged as string).getTime() >
            WINBACK_EVERY_DAYS * 86_400_000,
      )
      .map((r) => {
        const l = lapsed((r.days as unknown[]).map(n), n(r.today));
        return l
          ? {
              memberId: r.id as string,
              name: r.name as string,
              phone: (r.phone as string | null) ?? null,
              goneDays: l.goneDays,
              usualGap: l.usualGap,
            }
          : null;
      })
      .filter((c) => c !== null)
      .sort(
        (a, b) => a.goneDays - b.goneDays || a.name.localeCompare(b.name, 'id'),
      )
      .slice(0, MAX_WINBACK);
    return { customers };
  }

  private async kasbon(tenantId: string) {
    const rows = [
      ...(await this.db.execute(sql`
      select m.id, m.name, m.phone, sum(r.rest) as amount,
             max(${storeToday(tenantId)} - r.due_date) as overdue_days,
             (select max(o.created_at) from pos.proposal_outreach o
               where o.tenant_id = m.tenant_id and o.member_id = m.id and o.kind = 'kasbon') as last_reminded
        from pos.receivables r
        join pos.members m on m.tenant_id = r.tenant_id and m.id = r.member_id
       where r.tenant_id = ${tenantId} and r.rest > 0 and r.due_date < ${storeToday(tenantId)}
       group by m.id`)),
    ] as Row[];
    const due = rows.filter(
      (r) => n(r.overdue_days) >= KASBON_MIN_OVERDUE_DAYS,
    );
    const customers = due
      .filter(
        (r) =>
          !r.last_reminded ||
          Date.now() - new Date(r.last_reminded as string).getTime() >
            KASBON_EVERY_DAYS * 86_400_000,
      )
      .map((r) => ({
        memberId: r.id as string,
        name: r.name as string,
        phone: (r.phone as string | null) ?? null,
        amount: n(r.amount),
        overdueDays: n(r.overdue_days),
        lastRemindedAt: iso(r.last_reminded),
      }))
      .sort(
        (a, b) =>
          b.overdueDays - a.overdueDays || a.name.localeCompare(b.name, 'id'),
      );
    return {
      customers,
      youngCount: rows.length - due.length,
      total: customers.reduce((t, c) => t + c.amount, 0),
    };
  }

  private async restockCard(tenantId: string) {
    const r = await this.restock.list(tenantId, {
      days: 3,
      page: 1,
      perPage: 50,
    });
    return {
      products: r.summary.products,
      out: r.summary.out,
      suppliers: r.data
        .filter((g) => g.supplierId)
        .map((g) => ({ name: g.name!, products: g.products })),
    };
  }

  async dismiss(tenantId: string, input: z.infer<typeof DismissInput>) {
    await this.db.execute(sql`
      insert into pos.proposal_dismissals (tenant_id, kind, key, until)
      values (${tenantId}, ${input.kind}, ${input.key}, now() + make_interval(days => ${DISMISS_DAYS}))
      on conflict (tenant_id, kind, key) do update set until = excluded.until`);
    return { ok: true };
  }

  async undismiss(tenantId: string, input: z.infer<typeof DismissInput>) {
    await this.db.execute(sql`
      delete from pos.proposal_dismissals
       where tenant_id = ${tenantId} and kind = ${input.kind} and key = ${input.key}`);
    return { ok: true };
  }

  /** The person opened WhatsApp to this customer. A second open inside the window keeps the first row. */
  async outreach(s: PosSession, input: z.infer<typeof OutreachInput>) {
    const every =
      input.kind === 'winback' ? WINBACK_EVERY_DAYS : KASBON_EVERY_DAYS;
    return this.db.transaction(async (tx) => {
      const [m] = [
        ...(await tx.execute(sql`
          select id from pos.members where tenant_id = ${s.tenantId} and id = ${input.memberId}
             and deleted_at is null for update`)),
      ] as Row[];
      if (!m) throw new NotFoundException();
      const [recent] = [
        ...(await tx.execute(sql`
          select created_at from pos.proposal_outreach
           where tenant_id = ${s.tenantId} and member_id = ${input.memberId} and kind = ${input.kind}
             and created_at > now() - make_interval(days => ${every})
           order by created_at desc limit 1`)),
      ] as Row[];
      if (recent) return { at: iso(recent.created_at), first: false };
      const [row] = [
        ...(await tx.execute(sql`
          insert into pos.proposal_outreach (tenant_id, kind, member_id, actor_id)
          values (${s.tenantId}, ${input.kind}, ${input.memberId}, ${s.actorId}) returning created_at`)),
      ] as Row[];
      return { at: iso(row.created_at), first: true };
    });
  }

  async changePrice(s: PosSession, input: z.infer<typeof PriceInput>) {
    return this.db.transaction(async (tx) => {
      const [p] = [
        ...(await tx.execute(sql`
          select id, name, selling_price from pos.products
           where tenant_id = ${s.tenantId} and id = ${input.productId} and deleted_at is null for update`)),
      ] as Row[];
      if (!p) throw new NotFoundException();
      const old = n(p.selling_price);
      if (input.price === old)
        throw new ConflictException({
          code: 'same_price',
          message: 'Harganya sudah sama.',
        });
      // One pending change per product: a new one replaces it.
      await tx.execute(sql`
        update pos.price_changes set status = 'undone'
         where tenant_id = ${s.tenantId} and product_id = ${input.productId} and status = 'pending'`);
      const now = input.when === 'now';
      const [row] = [
        ...(await tx.execute(sql`
          insert into pos.price_changes
            (tenant_id, product_id, old_price, new_price, effective_at, status, applied_at, created_by)
          values (${s.tenantId}, ${input.productId}, ${old}, ${input.price},
                  ${now ? sql`now()` : sql`((${storeToday(s.tenantId)} + 1) + time '05:00') at time zone ${tz(s.tenantId)}`},
                  ${now ? 'applied' : 'pending'}, ${now ? sql`now()` : null}, ${s.actorId})
          returning id, status, effective_at`)),
      ] as Row[];
      if (now)
        await tx.execute(sql`
          update pos.products set selling_price = ${input.price}, updated_at = now()
           where tenant_id = ${s.tenantId} and id = ${input.productId}`);
      await recordAudit(tx, s, 'price_change', {
        target: {
          type: 'product',
          id: input.productId,
          label: p.name as string,
        },
        details: { oldPrice: old, newPrice: input.price, when: input.when },
      });
      return {
        id: row.id as string,
        status: row.status as string,
        effectiveAt: iso(row.effective_at),
        oldPrice: old,
        newPrice: input.price,
      };
    });
  }

  /** Urungkan: a pending change is dropped; an applied one goes back while it is fresh and nobody changed the price since. */
  async undoPrice(s: PosSession, id: string) {
    const tenantId = s.tenantId;
    return this.db.transaction(async (tx) => {
      const [c] = [
        ...(await tx.execute(sql`
          select c.id, c.product_id, c.status, c.old_price, c.new_price, c.applied_at, p.selling_price, p.name
            from pos.price_changes c
            join pos.products p on p.tenant_id = c.tenant_id and p.id = c.product_id
           where c.tenant_id = ${tenantId} and c.id = ${id} for update of c, p`)),
      ] as Row[];
      if (!c) throw new NotFoundException();
      const audit = (restored: number | null) =>
        recordAudit(tx, s, 'price_change_undo', {
          target: {
            type: 'product',
            id: c.product_id as string,
            label: c.name as string,
          },
          details: {
            oldPrice: n(c.old_price),
            newPrice: n(c.new_price),
            restored,
          },
        });
      if (c.status === 'pending') {
        await tx.execute(
          sql`update pos.price_changes set status = 'undone' where id = ${id}`,
        );
        await audit(null);
        return { status: 'undone', price: n(c.selling_price) };
      }
      const fresh =
        c.status === 'applied' &&
        Date.now() - new Date(c.applied_at as string).getTime() <=
          PRICE_UNDO_MINUTES * 60_000 &&
        n(c.selling_price) === n(c.new_price);
      if (!fresh)
        throw new ConflictException({
          code: 'undo_closed',
          message:
            'Harga ini tidak bisa diurungkan lagi. Ubah harganya di Produk.',
        });
      await tx.execute(sql`
        update pos.products set selling_price = ${n(c.old_price)}, updated_at = now()
         where tenant_id = ${tenantId} and id = ${c.product_id as string}`);
      await tx.execute(
        sql`update pos.price_changes set status = 'undone' where id = ${id}`,
      );
      await audit(n(c.old_price));
      return { status: 'undone', price: n(c.old_price) };
    });
  }

  /**
   * The job: applies every pending change whose time came, for every store (the row's own tenant). A change whose
   * product price was edited by hand since it was scheduled (review of PR 325) is dropped, never applied over the
   * newer price. Each applied change gets its audit row, by the person who approved it.
   */
  async applyDue(): Promise<number> {
    return this.db.transaction(async (tx) => {
      const due = [
        ...(await tx.execute(sql`
          select c.id, c.tenant_id, c.product_id, c.old_price, c.new_price, c.created_by,
                 p.selling_price, p.name, p.deleted_at,
                 case when t.user_id = c.created_by then 'owner' else 'cashier' end as actor_kind
            from pos.price_changes c
            join pos.products p on p.tenant_id = c.tenant_id and p.id = c.product_id
            join pos.tenants t on t.id = c.tenant_id
           where c.status = 'pending' and c.effective_at <= now()
           order by c.effective_at limit 200 for update of c, p skip locked`)),
      ] as Row[];
      let applied = 0;
      for (const c of due) {
        if (c.deleted_at || n(c.selling_price) !== n(c.old_price)) {
          await tx.execute(sql`
            update pos.price_changes set status = 'undone' where id = ${c.id as string}`);
          continue;
        }
        await tx.execute(sql`
          update pos.products set selling_price = ${n(c.new_price)}, updated_at = now()
           where tenant_id = ${c.tenant_id as string} and id = ${c.product_id as string}`);
        await tx.execute(sql`
          update pos.price_changes set status = 'applied', applied_at = now() where id = ${c.id as string}`);
        await recordAudit(
          tx,
          {
            tenantId: c.tenant_id as string,
            actorId: c.created_by as string,
            kind: c.actor_kind as 'owner' | 'cashier',
          },
          'price_change',
          {
            target: {
              type: 'product',
              id: c.product_id as string,
              label: c.name as string,
            },
            details: {
              oldPrice: n(c.old_price),
              newPrice: n(c.new_price),
              when: 'applied',
            },
          },
        );
        applied += 1;
      }
      return applied;
    });
  }

  /** Products whose price changed from a proposal in the last NEW_PRICE_TAG_HOURS hours: the till's "Harga baru". */
  async recentChanges(tenantId: string) {
    const rows = [
      ...(await this.db.execute(sql`
        select distinct product_id from pos.price_changes
         where tenant_id = ${tenantId} and status = 'applied'
           and applied_at > now() - make_interval(hours => ${NEW_PRICE_TAG_HOURS})`)),
    ] as Row[];
    return { productIds: rows.map((r) => r.product_id as string) };
  }
}
