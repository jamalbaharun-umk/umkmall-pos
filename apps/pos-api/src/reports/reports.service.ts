import { Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import {
  AGENT_LABEL,
  FINAL_SALE_STATUSES,
  HELPER_LABEL,
  reportSettings,
} from '../db/schema';
import { fieldError } from '../common/validation';
import { storeToday } from '../common/store-day';
import { ShiftsService } from '../shifts/shifts.service';
import {
  TIMEZONE_UNKNOWN,
  type DateRange,
  type Period,
  type ReportCashier,
} from './reports.schemas';
import {
  cashierSummary,
  namesInOrder,
  pageFields,
  pageWindow,
  type PageArgs,
} from './report-page';

export const DEFAULT_TIMEZONE = 'Asia/Jakarta';
/** Line reports return at most this many rows; totals always cover the whole range. */
export const ROW_CAP = 5000;
/** "Tidak laku": no net sale in this many store days, today included. */
export const UNSOLD_DAYS = 30;

const TRUNC: Record<Period, string> = {
  today: 'day',
  week: 'week', // ISO: Monday
  month: 'month',
  year: 'year',
};

type Row = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0);
/** Who rang it up: the owner, or the cashier's name (Lakasir's cashier report shows the seller of each sale). */
/**
 * V3L-01: the rows of one picker entry. `alias` is the table holding `actor_id` and `actor_kind` (a sale, or a
 * kasbon instalment); an agent entry keeps only the agent's rows, a person entry everything else under that id.
 */
const ofCashier = (c: ReportCashier | undefined, alias?: string) => {
  if (!c) return sql``;
  const col = (name: string) => sql.raw(alias ? `${alias}.${name}` : name);
  return c.agent
    ? sql`and ${col('actor_id')} = ${c.id} and ${col('actor_kind')} = 'agent'`
    : sql`and ${col('actor_id')} = ${c.id} and ${col('actor_kind')} <> 'agent'`;
};
/** The picker value of a row's person: `agent:<id>` for UMKMall's agent, the actor id for everyone else. */
const cashierKey = (r: Row) =>
  r.actor_kind === 'agent'
    ? `agent:${r.actor_id as string}`
    : (r.actor_id as string);

const cashierName = (r: Row) =>
  r.actor_kind === 'owner'
    ? 'Pemilik'
    : r.actor_kind === 'agent'
      ? AGENT_LABEL
      : r.actor_kind === 'helper'
        ? HELPER_LABEL
        : ((r.staff_name as string | null) ?? 'Staf');

/**
 * The one place a metric is defined (Lakasir swapped revenue and profit, flaw 5).
 * revenue = Σ sale totals = grossSales − discount − voucher + tax (paid by customers);
 * grossProfit = revenue − tax − cost (tax is owed, not earned; equals revenue − cost at tax 0). Owner
 * ruling 2026-11-25: this holds everywhere, the profit and loss report included.
 * rounding = Σ cash rounding (UMK-1993): its own line, outside revenue and gross profit;
 * revenue + rounding is what customers owed.
 */
function metrics(r: Row) {
  const revenue = n(r.revenue);
  const tax = n(r.tax);
  const cost = n(r.cost);
  return {
    salesCount: n(r.sales_count),
    grossSales: n(r.gross_sales),
    discount: n(r.discount),
    voucher: n(r.voucher),
    tax,
    revenue,
    cost,
    grossProfit: revenue - tax - cost,
    rounding: n(r.rounding),
  };
}

/**
 * Read-only reports and dashboard metrics (Lakasir DashboardController + *ReportService). Every query filters
 * tenant_id = session tenant; day boundaries are computed by Postgres in the store's timezone, half-open.
 */
/** Receipts only: a sale awaiting payment or cancelled for want of one is in no report (UMK-1991). */
const FINAL_LIST = sql.raw(FINAL_SALE_STATUSES.map((s) => `'${s}'`).join(', '));
const FINAL = sql`and status in (${FINAL_LIST})`;

@Injectable()
export class ReportsService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly shiftsService: ShiftsService,
  ) {}

  private async rows(q: SQL): Promise<Row[]> {
    return [...(await this.db.execute(q))] as Row[];
  }

  async timezone(tenantId: string): Promise<string> {
    const [row] = await this.rows(
      sql`select timezone from pos.report_settings where tenant_id = ${tenantId}`,
    );
    return (row?.timezone as string | undefined) ?? DEFAULT_TIMEZONE;
  }

  async settings(tenantId: string) {
    return { timezone: await this.timezone(tenantId) };
  }

  async updateSettings(tenantId: string, timezone: string) {
    // Postgres resolves the boundaries, so its tz database is the authority (Node's ICU list may differ).
    const [known] = await this.rows(
      sql`select 1 from pg_timezone_names where name = ${timezone}`,
    );
    if (!known) throw fieldError('timezone', TIMEZONE_UNKNOWN);
    await this.db
      .insert(reportSettings)
      .values({ tenantId, timezone })
      .onConflictDoUpdate({
        target: reportSettings.tenantId,
        set: { timezone },
      });
    return { timezone };
  }

  /** `[from 00:00, to+1 00:00)` in the store's timezone, as timestamptz expressions. */
  bounds(r: DateRange, tz: string) {
    return {
      start: sql`((${r.from}::date)::timestamp at time zone ${tz})`,
      end: sql`(((${r.to}::date) + 1)::timestamp at time zone ${tz})`,
    };
  }

  /**
   * Sales PAID in `[start, end)` (`paid_at`: when the sale was rung up, or for a sale that waited for a
   * payment gateway the moment it was paid, owner ruling 2026-11-25) minus the voids DONE in `[start, end)`
   * (UMK-1962, owner ruling on G-09): a sale stays in the figures of its own day for ever, and its void is a reversal in the figures
   * of the day the void was done. A same-day void nets to zero; a void of an older receipt makes that
   * day's figures lower (even negative) and never changes an earlier day. The reversal uses the figures
   * stored on pos.sale_voids (the sale's own, cost as stored at the sale).
   */
  private async salesMetrics(
    tenantId: string,
    start: SQL,
    end: SQL,
    cashier?: ReportCashier,
  ) {
    // V3j-01: a void counts against the cashier of the sale it reverses (on the void's day), never whoever pressed
    // it, so one cashier's figures net their own receipts and nobody else's.
    const by = ofCashier(cashier);
    const byVoidedSale = cashier
      ? sql`and sale_id in (select id from pos.sales where tenant_id = ${tenantId} ${ofCashier(cashier)})`
      : sql``;
    const sums = (table: SQL, at: SQL, only: SQL = sql``, who: SQL = by) => sql`
      (select count(*) as n, coalesce(sum(subtotal), 0) as gross_sales,
              coalesce(sum(discount), 0) as discount,
              coalesce(sum(voucher_discount), 0) as voucher, coalesce(sum(tax), 0) as tax,
              coalesce(sum(total), 0) as revenue, coalesce(sum(cost_total), 0) as cost,
              coalesce(sum(rounding), 0) as rounding
         from ${table}
        where tenant_id = ${tenantId} and ${at} >= ${start} and ${at} < ${end} ${only} ${who})`;
    const [r] = await this.rows(sql`
      select s.n - v.n as sales_count, s.gross_sales - v.gross_sales as gross_sales,
             s.discount - v.discount as discount, s.voucher - v.voucher as voucher,
             s.tax - v.tax as tax, s.revenue - v.revenue as revenue, s.cost - v.cost as cost,
             s.rounding - v.rounding as rounding, v.n as void_count
        from ${sums(sql`pos.sales`, sql`paid_at`, FINAL)} s,
             ${sums(sql`pos.sale_voids`, sql`created_at`, sql``, byVoidedSale)} v`);
    return { ...metrics(r), voidCount: n(r.void_count) };
  }

  /**
   * UMK-1964: of the revenue in `[start, end)`, the part rung up as kasbon (a sale with a receivable), by the
   * same rule as `salesMetrics` (sales by `paid_at` minus voids by the void's time). Lunas = revenue − this.
   */
  private async creditRevenue(
    tenantId: string,
    start: SQL,
    end: SQL,
    cashier?: ReportCashier,
  ) {
    const bySale = ofCashier(cashier, 's');
    // V3j-01: by the voided sale's cashier, as `salesMetrics`.
    const byVoid = cashier
      ? sql`and exists (select 1 from pos.sales vs where vs.tenant_id = v.tenant_id and vs.id = v.sale_id ${ofCashier(cashier, 'vs')})`
      : sql``;
    const [r] = await this.rows(sql`
      select (select coalesce(sum(s.total), 0) from pos.sales s
               where s.tenant_id = ${tenantId} and s.paid_at >= ${start} and s.paid_at < ${end}
                 and s.status in (${FINAL_LIST}) ${bySale}
                 and exists (select 1 from pos.receivables r
                              where r.tenant_id = s.tenant_id and r.sale_id = s.id))
           - (select coalesce(sum(v.total), 0) from pos.sale_voids v
               where v.tenant_id = ${tenantId} and v.created_at >= ${start} and v.created_at < ${end} ${byVoid}
                 and exists (select 1 from pos.receivables r
                              where r.tenant_id = v.tenant_id and r.sale_id = v.sale_id)) as credit`);
    return n(r.credit);
  }

  /**
   * UMK-1964 "Piutang dibayar (uang masuk)": kasbon instalments received in `[start, end)` minus the instalments
   * that voids done in `[start, end)` gave back. Not revenue: the kasbon sale was counted when it was rung up.
   * A kasbon's down payment (the book row written with the sale, the only one without an Idempotency-Key) is part
   * of that sale and is left out. The kasbon report's "Dibayar bulan ini" is this figure for the month.
   */
  async receivablePaid(
    tenantId: string,
    start: SQL,
    end: SQL,
    cashier?: ReportCashier,
  ) {
    const byPayment = ofCashier(cashier, 'p');
    // V3j-01: an instalment a void gives back comes off whoever took it, the same person it was counted for.
    const byVoid = byPayment;
    const [r] = await this.rows(sql`
      select (select coalesce(sum(p.amount), 0) from pos.receivable_payments p
               where p.tenant_id = ${tenantId} and p.idempotency_key is not null
                 and p.created_at >= ${start} and p.created_at < ${end} ${byPayment})
           - (select coalesce(sum(p.amount), 0) from pos.sale_voids v
                join pos.receivables r on r.tenant_id = v.tenant_id and r.sale_id = v.sale_id
                join pos.receivable_payments p on p.tenant_id = r.tenant_id and p.receivable_id = r.id
               where v.tenant_id = ${tenantId} and p.idempotency_key is not null
                 and v.created_at >= ${start} and v.created_at < ${end} ${byVoid}) as paid`);
    return n(r.paid);
  }

  /**
   * The hook of the profit and loss report (UMK-1984): the same revenue, tax, cost and rounding as
   * every report here, for whole store days `[from, to]`; with `cutoff` (a timestamptz expression) the
   * window ends there when that is earlier ("up to the same moment one period ago").
   */
  async salesTotals(
    tenantId: string,
    tz: string,
    range: DateRange,
    cutoff?: SQL,
  ) {
    const { start, end } = this.bounds(range, tz);
    return this.salesMetrics(
      tenantId,
      start,
      cutoff ? sql`least(${end}, ${cutoff})` : end,
    );
  }

  /**
   * UMK-2072 (owner ruling 2026-11-26) "Susut stok": the cost of the units approved stock opnames took out, for
   * whole store days `[from, to]` (with `cutoff` as `salesTotals`), dated by the opname's approval. Each unit at
   * the cost of the batch it was drawn from (FIFO, `stock_movements.batch_id`). Owner ruling on PR 72 (major 4): a
   * surplus (a positive opname line: a new batch at the latest batch cost, which becomes cost of goods when sold) is
   * netted against the shrinkage of the same period, never below 0, so a miscount found again later is not lost
   * twice: max(0, missing − surplus). The floor applies to the QUERIED range as a whole, not per day or month: a
   * month of net surplus counts 0 on its own but lowers the shrinkage of a wider range that holds it, so the
   * figures of two ranges do not add up to the figure of their union. A draft opname has no movements. Integer rupiah. Reason `opname` is written
   * only by an approved stock opname (`StockOpnameService.approve`, both signs; `StockService.receive` names it for
   * a positive adjustment), and every such movement carries the opname's id in `ref_id`: the join keeps it so.
   */
  async shrinkage(
    tenantId: string,
    tz: string,
    range: DateRange,
    cutoff?: SQL,
  ) {
    const { start, end } = this.bounds(range, tz);
    const until = cutoff ? sql`least(${end}, ${cutoff})` : end;
    // a6-07: units written off ("Kurangi stok": rusak, hilang, kedaluwarsa, dipakai sendiri) are a loss of their
    // own, added after the floor: a surplus found by a count never cancels goods that were thrown away.
    const [r] = await this.rows(sql`
      select greatest(coalesce(sum(-m.delta * b.unit_cost), 0), 0)
             + (select coalesce(sum(w.cost_total), 0) from pos.stock_write_offs w
                 where w.tenant_id = ${tenantId} and w.created_at >= ${start} and w.created_at < ${until})
             as shrinkage
        from pos.stock_movements m
        join pos.stock_opnames o on o.tenant_id = m.tenant_id and o.id = m.ref_id
        join pos.stock_batches b on b.tenant_id = m.tenant_id and b.id = m.batch_id
       where m.tenant_id = ${tenantId} and m.reason = 'opname'
         and o.status = 'approved' and o.approved_at >= ${start} and o.approved_at < ${until}`);
    return n(r.shrinkage);
  }

  /**
   * UMK-2130 "Modal belum diisi": how many products were sold in whole store days `[from, to]` (by `paid_at`, as
   * every sales figure; a voided receipt left out) on a line whose stored cost is 0 while it was charged. Their
   * cost counts as Rp0 in every profit, so a screen warns that the profit is not complete.
   */
  async costMissing(tenantId: string, tz: string, range: DateRange) {
    const { start, end } = this.bounds(range, tz);
    const [r] = await this.rows(sql`
      select count(distinct l.product_id) as products
        from pos.sale_lines l
        join pos.sales s on s.tenant_id = l.tenant_id and s.id = l.sale_id
       where l.tenant_id = ${tenantId} and s.status = 'completed'
         and s.paid_at >= ${start} and s.paid_at < ${end}
         and l.cost_total = 0 and l.line_total > 0`);
    return { products: n(r.products) };
  }

  /**
   * Current period so far vs the same span one period earlier ("this week so far" vs "last week up to the same
   * moment"). Lakasir compared overlapping windows.
   */
  async dashboard(tenantId: string, period: Period) {
    const tz = await this.timezone(tenantId);
    const unit = TRUNC[period];
    const step = sql`(${`1 ${unit}`})::interval`;
    const local = sql`(now() at time zone ${tz})`;
    const start = sql`date_trunc(${unit}, ${local})`;
    const [current, previous, previousFull, weekAgo] = await Promise.all([
      this.salesMetrics(
        tenantId,
        sql`(${start} at time zone ${tz})`,
        sql`now()`,
      ),
      this.salesMetrics(
        tenantId,
        sql`((${start} - ${step}) at time zone ${tz})`,
        sql`((${local} - ${step}) at time zone ${tz})`,
      ),
      // The whole period before (yesterday all day), for the line the owner reads as "yesterday".
      this.salesMetrics(
        tenantId,
        sql`((${start} - ${step}) at time zone ${tz})`,
        sql`(${start} at time zone ${tz})`,
      ),
      // Today only: the same weekday a week ago up to the same moment ("dibanding Selasa lalu").
      period === 'today'
        ? this.salesMetrics(
            tenantId,
            sql`((${start} - interval '7 days') at time zone ${tz})`,
            sql`((${local} - interval '7 days') at time zone ${tz})`,
          )
        : Promise.resolve(null),
    ]);
    const [range] = await this.rows(
      sql`select to_char(${start}, 'YYYY-MM-DD') as "from", to_char(${local}, 'YYYY-MM-DD') as "to"`,
    );
    return {
      period,
      timezone: tz,
      from: range.from,
      to: range.to,
      current,
      previous,
      previousFull,
      weekAgo,
    };
  }

  /**
   * The lines behind `salesMetrics`: every line of a sale paid in the range, plus, for every void done
   * in the range, the voided sale's lines again with negative quantity, amount and cost, dated at the void
   * and attributed to the voided sale's cashier (V3j-01): a cashier's figures net their own receipts.
   */
  lineRows(tenantId: string, start: SQL, end: SQL, cashier?: ReportCashier) {
    const bySale = ofCashier(cashier, 's');
    const byVoid = bySale;
    return sql`(
      select 'sale' as kind, s.paid_at as at, s.number, s.actor_kind, s.actor_id,
             l.id as line_id, l.product_id, l.name, l.qty, l.unit, l.base_qty, l.unit_price, l.line_total, l.discount, l.cost_total
        from pos.sale_lines l
        join pos.sales s on s.tenant_id = l.tenant_id and s.id = l.sale_id
       where s.tenant_id = ${tenantId} and s.paid_at >= ${start} and s.paid_at < ${end}
         and s.status in (${FINAL_LIST}) ${bySale}
      union all
      select 'void', v.created_at, s.number, s.actor_kind, s.actor_id,
             l.id, l.product_id, l.name, -l.qty, l.unit, -l.base_qty, l.unit_price, -l.line_total, -l.discount, -l.cost_total
        from pos.sale_voids v
        join pos.sales s on s.tenant_id = v.tenant_id and s.id = v.sale_id
        join pos.sale_lines l on l.tenant_id = v.tenant_id and l.sale_id = v.sale_id
       where v.tenant_id = ${tenantId} and v.created_at >= ${start} and v.created_at < ${end} ${byVoid})`;
  }

  /**
   * `cashierId` narrows every figure and row to what one person rang up (and the voids of those sales), by the same
   * rules as the whole store, so the filtered totals are computed, never cut from the full ones. `cashiers` always
   * lists everyone with a row in the unfiltered range, for the picker.
   */
  async sales(
    tenantId: string,
    range: DateRange,
    cashier?: ReportCashier,
    page?: PageArgs,
  ) {
    const tz = await this.timezone(tenantId);
    const { start, end } = this.bounds(range, tz);
    const lineRows = this.lineRows(tenantId, start, end, cashier);
    const from = sql`${lineRows} x
          join pos.products p on p.tenant_id = ${tenantId} and p.id = x.product_id
          left join pos.staff st on st.tenant_id = ${tenantId} and st.id = x.actor_id`;
    const order = sql`order by x.at, x.number, x.kind, x.line_id`;
    const win = page && pageWindow(page, ROW_CAP);
    const [lines, totals, credit, repaid, people] = await Promise.all([
      this.rows(sql`
        select x.number, x.kind, to_char(x.at at time zone ${tz}, 'YYYY-MM-DD HH24:MI') as time,
               x.actor_kind, st.name as staff_name,
               p.sku, x.name, x.qty, coalesce(x.unit, p.unit) as unit, x.unit_price, x.line_total, x.discount, x.cost_total
          from ${from}
         ${order}
         ${win ? sql`limit ${win.limit} offset ${win.offset}` : sql`limit ${ROW_CAP + 1}`}`),
      this.salesMetrics(tenantId, start, end, cashier),
      this.creditRevenue(tenantId, start, end, cashier),
      this.receivablePaid(tenantId, start, end, cashier),
      // One pass over every line of the range, per person: the picker, the quantity total and, for a page, the
      // row count and the cashier names. The cashier filter keeps exactly the lines of that actor id (`lineRows`).
      this.rows(sql`
        select x.actor_id, x.actor_kind, st.name as staff_name,
               count(p.id) as n, coalesce(sum(x.qty), 0) as qty, min(x.at) as first_at
          from ${this.lineRows(tenantId, start, end)} x
          left join pos.products p on p.tenant_id = ${tenantId} and p.id = x.product_id
          left join pos.staff st on st.tenant_id = ${tenantId} and st.id = x.actor_id
         group by x.actor_id, x.actor_kind, st.name`),
    ]);
    const mine = people.filter(
      (r) =>
        !cashier ||
        (r.actor_id === cashier.id &&
          (r.actor_kind === 'agent') === cashier.agent),
    );
    const whole = page ? mine.reduce((a, r) => a + n(r.n), 0) : lines.length;
    const paged = page && {
      ...pageFields(page, Math.min(whole, ROW_CAP)),
      // Who rang up the rows of the range (all of them, also past the cap), by their first row.
      cashierNames: namesInOrder(
        mine
          .filter((r) => n(r.n) > 0)
          .sort(
            (a, b) =>
              new Date(a.first_at as string).getTime() -
              new Date(b.first_at as string).getTime(),
          )
          .map(cashierName),
      ),
    };
    return {
      ...range,
      timezone: tz,
      truncated: whole > ROW_CAP,
      // V3L-01: one entry per picker value (an actor id can sell as a person and through UMKMall's agent).
      cashiers: [
        ...new Map(
          people.map((r) => [
            cashierKey(r),
            { id: cashierKey(r), name: cashierName(r) },
          ]),
        ).values(),
      ].sort((a, b) => a.name.localeCompare(b.name, 'id')),
      rows: lines.slice(0, ROW_CAP).map((r) => ({
        number: n(r.number),
        // `void`: the reversal of a voided receipt, at the time of the void, with negative figures.
        kind: r.kind as 'sale' | 'void',
        time: r.time as string,
        cashier: cashierName(r),
        sku: r.sku as string,
        name: r.name as string,
        // In the line's own unit (`unit`): qty × unitPrice = lineTotal.
        qty: n(r.qty),
        unit: r.unit as string,
        unitPrice: n(r.unit_price),
        lineTotal: n(r.line_total),
        // UMK-1990: the line discount; the line's gross profit is on what it was charged after it.
        discount: n(r.discount),
        cost: n(r.cost_total),
        grossProfit: n(r.line_total) - n(r.discount) - n(r.cost_total),
      })),
      totals: {
        // Totalled as rung up, in each line's own unit (UMK-1985); the product report counts base units.
        qty: mine.reduce((a, r) => a + n(r.qty), 0),
        ...totals,
        // UMK-1964: revenue split into Lunas and Kasbon (settledSales + creditSales = revenue), and the kasbon
        // instalments received, shown apart: money in, not new revenue.
        settledSales: totals.revenue - credit,
        creditSales: credit,
        receivablePaid: repaid,
      },
      ...paged,
    };
  }

  /**
   * Per product; bounded by catalog size, so uncapped. A product's sales are after its line discounts (UMK-1990);
   * the order discount, the voucher and tax appear only in totals.
   */
  async products(
    tenantId: string,
    range: DateRange,
    categoryId?: string,
    page?: PageArgs,
  ) {
    const tz = await this.timezone(tenantId);
    const { start, end } = this.bounds(range, tz);
    const byCategory = categoryId
      ? sql`where p.category_id = ${categoryId}`
      : sql``;
    // A product sold and voided inside the range nets to nothing and is left out.
    const grouped = sql`
        select p.id, p.sku, p.name, sum(x.base_qty) as qty, sum(x.line_total - x.discount) as sales,
               sum(x.cost_total) as cost
          from ${this.lineRows(tenantId, start, end)} x
          join pos.products p on p.tenant_id = ${tenantId} and p.id = x.product_id
         ${byCategory}
         group by p.id
        having sum(x.base_qty) <> 0 or sum(x.line_total - x.discount) <> 0 or sum(x.cost_total) <> 0`;
    const win = page && pageWindow(page);
    const [rows, totals, cats] = await Promise.all([
      win
        ? // One grouping for the page and the sums of every row: the sums come back on each row, and on one row of
          // nulls when the page is past the end.
          this.rows(sql`
            with g as materialized (${grouped}),
                 t as (select count(*) as row_count, coalesce(sum(qty), 0) as sum_qty,
                              coalesce(sum(sales), 0) as sum_sales, coalesce(sum(cost), 0) as sum_cost from g)
            select t.*, r.* from t
              left join lateral (
                select g.* from g order by g.sales desc, g.name, g.id limit ${win.limit} offset ${win.offset}) r on true`)
        : this.rows(sql`${grouped} order by sales desc, p.name, p.id`),
      this.salesMetrics(tenantId, start, end),
      this.categories(tenantId),
    ]);
    if (win) {
      const [t] = rows;
      return this.productReport(range, tz, categoryId, cats, totals, {
        rows: rows.filter((r) => r.id != null),
        qty: n(t.sum_qty),
        sales: n(t.sum_sales),
        cost: n(t.sum_cost),
        paging: pageFields(page, n(t.row_count)),
      });
    }
    return this.productReport(range, tz, categoryId, cats, totals, {
      rows,
    });
  }

  /** The product report's answer; whole, the row sums are taken from its rows, paged they come from SQL. */
  private productReport(
    range: DateRange,
    tz: string,
    categoryId: string | undefined,
    cats: { id: string; name: string }[],
    totals: ReturnType<typeof metrics> & { voidCount: number },
    part: {
      rows: Row[];
      qty?: number;
      sales?: number;
      cost?: number;
      paging?: ReturnType<typeof pageFields>;
    },
  ) {
    const items = part.rows.map((r) => ({
      productId: r.id as string,
      sku: r.sku as string,
      name: r.name as string,
      qty: n(r.qty),
      sales: n(r.sales),
      cost: n(r.cost),
      grossProfit: n(r.sales) - n(r.cost),
    }));
    // The rows are net of line discounts. `grossSales` and `discount` keep their meaning of every other report (the
    // agent tools read them); `netSales` (the sum of the rows) and `orderDiscount` (the discount without the line
    // discounts) are the Total row, and netSales - orderDiscount - voucher + tax = revenue.
    const netSales = part.sales ?? items.reduce((a, r) => a + r.sales, 0);
    const rowCost = part.cost ?? items.reduce((a, r) => a + r.cost, 0);
    const rowQty = part.qty ?? items.reduce((a, r) => a + r.qty, 0);
    return {
      ...range,
      timezone: tz,
      // R10 a8-15: the picker lists the store's live categories; `category` is the one picked (null: every product).
      categories: cats,
      category: cats.find((c) => c.id === categoryId) ?? null,
      rows: items,
      // The rows' own sum. With a category this is the total to show: the order discount, the voucher, tax and
      // rounding belong to a receipt, not to a category, so `totals` stays the whole store's.
      rowTotals: {
        qty: rowQty,
        sales: netSales,
        cost: rowCost,
        grossProfit: netSales - rowCost,
      },
      totals: {
        qty: rowQty,
        ...totals,
        netSales,
        orderDiscount: totals.discount - (totals.grossSales - netSales),
      },
      ...part.paging,
    };
  }

  /** The store's live categories by name, for the report pickers. */
  private async categories(tenantId: string) {
    const rows = await this.rows(sql`
      select id, name from pos.categories
       where tenant_id = ${tenantId} and deleted_at is null
       order by lower(name), id`);
    return rows.map((r) => ({ id: r.id as string, name: r.name as string }));
  }

  /**
   * R10 r10-a8-02 "Tidak laku 30 hari": stocked products for sale (type `product`, live) with stock on hand and no
   * net units sold in the last `UNSOLD_DAYS` store days (today included; a sale voided inside the window does not
   * count), made before that window began (a product added this month is not dead stock). `value` is the stock at
   * its batch cost. Most valuable first; `total` and `value` cover all of them, `rows` stop at `limit`.
   */
  async unsold(
    tenantId: string,
    opts: { limit?: number; categoryId?: string; days?: number } = {},
  ) {
    const days = opts.days ?? UNSOLD_DAYS;
    const tz = await this.timezone(tenantId);
    const today = storeToday(tenantId);
    const start = sql`((${today} - ${days - 1}::int)::timestamp at time zone ${tz})`;
    const end = sql`((${today} + 1)::timestamp at time zone ${tz})`;
    const byCategory = opts.categoryId
      ? sql`and p.category_id = ${opts.categoryId}`
      : sql``;
    const rows = await this.rows(sql`
      select p.id, p.sku, p.name, p.unit, c.name as category,
             sum(b.qty_remaining) as on_hand, sum(b.qty_remaining * b.unit_cost) as value,
             (select to_char(max(s.paid_at) at time zone ${tz}, 'YYYY-MM-DD')
                from pos.sale_lines l
                join pos.sales s on s.tenant_id = l.tenant_id and s.id = l.sale_id
               where l.tenant_id = p.tenant_id and l.product_id = p.id and s.status in (${FINAL_LIST})
                 -- A voided receipt is not a sale of the item.
                 and not exists (select 1 from pos.sale_voids v where v.tenant_id = s.tenant_id and v.sale_id = s.id)) as last_sold
        from pos.products p
        join pos.stock_batches b on b.tenant_id = p.tenant_id and b.product_id = p.id
        join pos.categories c on c.tenant_id = p.tenant_id and c.id = p.category_id
       where p.tenant_id = ${tenantId} and p.type = 'product' and p.deleted_at is null
         and p.created_at < ${start} ${byCategory}
         and p.id not in (
           select x.product_id from ${this.lineRows(tenantId, start, end)} x
            group by x.product_id
           having sum(x.base_qty) > 0)
       group by p.id, c.name
      having sum(b.qty_remaining) > 0
       order by value desc, p.name, p.id`);
    // R10 g69-11: how many products have stock at all, so an empty list can say why it is empty.
    const [stocked] = await this.rows(sql`
      select count(*)::int as n from (
        select p.id from pos.products p
          join pos.stock_batches b on b.tenant_id = p.tenant_id and b.product_id = p.id
         where p.tenant_id = ${tenantId} and p.type = 'product' and p.deleted_at is null ${byCategory}
         group by p.id
        having sum(b.qty_remaining) > 0) x`);
    const cut = opts.limit ? rows.slice(0, opts.limit) : rows.slice(0, ROW_CAP);
    return {
      days,
      timezone: tz,
      total: rows.length,
      stocked: n(stocked?.n),
      value: rows.reduce((a, r) => a + n(r.value), 0),
      truncated: !opts.limit && rows.length > ROW_CAP,
      rows: cut.map((r) => ({
        productId: r.id as string,
        sku: r.sku as string,
        name: r.name as string,
        unit: r.unit as string,
        category: r.category as string,
        onHand: n(r.on_hand),
        value: n(r.value),
        lastSoldAt: (r.last_sold as string | null) ?? null,
      })),
    };
  }

  /** Shifts opened in the range, with their cashier and sales. A shift's sales count wholly to its row. */
  async shifts(tenantId: string, range: DateRange, page?: PageArgs) {
    const tz = await this.timezone(tenantId);
    const { start, end } = this.bounds(range, tz);
    const inRange = sql`sh.tenant_id = ${tenantId} and sh.opened_at >= ${start} and sh.opened_at < ${end}`;
    const win = page && pageWindow(page);
    // "Laporan kasir" picks one cashier by the id of their summary line: the shift's actor id (`cashierSummary`).
    const byCashier = page?.shiftCashier
      ? sql`and sh.actor_id::text = ${page.shiftCashier}`
      : sql``;
    const sums = (table: SQL, only: SQL = sql``) => sql`
      select count(*) as n, coalesce(sum(x.subtotal), 0) as gross_sales,
             coalesce(sum(x.discount), 0) as discount,
             coalesce(sum(x.voucher_discount), 0) as voucher, coalesce(sum(x.tax), 0) as tax,
             coalesce(sum(x.total), 0) as revenue, coalesce(sum(x.cost_total), 0) as cost,
             coalesce(sum(x.rounding), 0) as rounding
        from ${table} x
       where x.tenant_id = sh.tenant_id and x.shift_id = sh.id ${only}`;
    // A shift's row = the sales rung up in it minus the voids done in it (UMK-1962). The shift a voided
    // sale was rung up in keeps that sale, so a closed shift's row never changes. Each part is
    // aggregated apart (lateral), so none multiplies another's rows.
    const rows = await this.rows(sql`
      select sh.id, sh.actor_kind, sh.actor_id, st.name as staff_name,
             to_char(sh.opened_at at time zone ${tz}, 'YYYY-MM-DD HH24:MI') as opened_at,
             to_char(sh.closed_at at time zone ${tz}, 'YYYY-MM-DD HH24:MI') as closed_at,
             sh.opening_cash, sh.expected_cash, sh.counted_cash,
             c.cash_in, c.cash_out, c.receivable_payments, c.void_refunds,
             c.expenses, c.expense_reversals, c.manual_in, c.manual_out, c.collector_deposits,
             c.receivable_reversals,
             c.purchase_payments, c.purchase_payment_reversals, c.purchase_refunds, c.purchase_refund_reversals,
             s.n - v.n as sales_count, s.gross_sales - v.gross_sales as gross_sales,
             s.discount - v.discount as discount, s.voucher - v.voucher as voucher,
             s.tax - v.tax as tax, s.revenue - v.revenue as revenue, s.cost - v.cost as cost,
             s.rounding - v.rounding as rounding, v.n as void_count
        from pos.shifts sh
        left join pos.staff st on st.tenant_id = sh.tenant_id and st.id = sh.actor_id
        cross join lateral (${sums(sql`pos.sales`, FINAL)}) s
        cross join lateral (${sums(sql`pos.sale_voids`)}) v
        cross join lateral (
          select coalesce(sum(e.amount) filter (where e.direction = 'in'), 0) as cash_in,
                 coalesce(sum(e.amount) filter (where e.direction = 'out'), 0) as cash_out,
                 coalesce(sum(e.amount) filter (where e.direction = 'in' and e.kind = 'receivable_payment'), 0)
                   as receivable_payments,
                 coalesce(sum(e.amount) filter (where e.direction = 'out' and e.kind = 'void_refund'), 0)
                   as void_refunds,
                 coalesce(sum(e.amount) filter (where e.direction = 'out' and e.kind = 'expense'), 0)
                   as expenses,
                 coalesce(sum(e.amount) filter (where e.direction = 'in' and e.kind = 'expense_reversal'), 0)
                   as expense_reversals,
                 coalesce(sum(e.amount) filter (where e.direction = 'in' and e.kind = 'manual_in'), 0)
                   as manual_in,
                 coalesce(sum(e.amount) filter (where e.direction = 'out' and e.kind = 'manual_out'), 0)
                   as manual_out,
                 coalesce(sum(e.amount) filter (where e.direction = 'in' and e.kind = 'collector_deposit'), 0)
                   as collector_deposits,
                 coalesce(sum(e.amount) filter (where e.direction = 'out' and e.kind = 'receivable_reversal'), 0)
                   as receivable_reversals,
                 coalesce(sum(e.amount) filter (where e.direction = 'out' and e.kind = 'purchase_payment'), 0)
                   as purchase_payments,
                 coalesce(sum(e.amount) filter (where e.direction = 'in' and e.kind = 'purchase_payment_reversal'), 0)
                   as purchase_payment_reversals,
                 coalesce(sum(e.amount) filter (where e.direction = 'in' and e.kind = 'purchase_refund'), 0)
                   as purchase_refunds,
                 coalesce(sum(e.amount) filter (where e.direction = 'out' and e.kind = 'purchase_refund_reversal'), 0)
                   as purchase_refund_reversals
            from pos.shift_cash_entries e
           where e.tenant_id = sh.tenant_id and e.shift_id = sh.id) c
       where ${inRange} ${byCashier}
       order by sh.opened_at, sh.id
       ${win ? sql`limit ${win.limit} offset ${win.offset}` : sql``}`);
    // An open shift stores no expected cash yet: the same figure the shift screens and the close use.
    const expectedOf = new Map(
      await Promise.all(
        rows
          .filter((r) => r.closed_at == null)
          .map(
            async (r) =>
              [
                r.id as string,
                await this.shiftsService.expectedCashOf(
                  this.db,
                  tenantId,
                  r.id as string,
                ),
              ] as const,
          ),
      ),
    );
    const items = rows.map((r) => {
      const counted = r.counted_cash == null ? null : n(r.counted_cash);
      const expected =
        expectedOf.get(r.id as string) ??
        (r.expected_cash == null ? null : n(r.expected_cash));
      return {
        shiftId: r.id as string,
        cashier: cashierName(r),
        // Who ran the shift (the owner's user id or a staff id): the per-cashier summary groups by it, not the name.
        cashierId: r.actor_id as string,
        openedAt: r.opened_at as string,
        closedAt: (r.closed_at as string | null) ?? null,
        openingCash: n(r.opening_cash),
        receivablePayments: n(r.receivable_payments),
        // Cash of corrected kasbon instalments taken back out of the drawer (part of cashOut, UMK-1971).
        receivableReversals: n(r.receivable_reversals),
        voidRefunds: n(r.void_refunds),
        // Paid from the drawer (expenses and supplier payments, UMK-1984) and voided ones put back.
        expenses: n(r.expenses),
        expenseReversals: n(r.expense_reversals),
        // Cash put in or taken out of the drawer by hand (UMK-1924 U3).
        manualIn: n(r.manual_in),
        manualOut: n(r.manual_out),
        // Collectors' outside-shift cash received into the drawer ("Setoran penagih").
        collectorDeposits: n(r.collector_deposits),
        // Suppliers paid for a purchase from the drawer, and those payments voided while it was open (UMK-1970).
        purchasePayments: n(r.purchase_payments),
        purchasePaymentReversals: n(r.purchase_payment_reversals),
        // Money suppliers handed back into the drawer after a return, and those voided while it was open.
        purchaseRefunds: n(r.purchase_refunds),
        purchaseRefundReversals: n(r.purchase_refund_reversals),
        voidCount: n(r.void_count),
        cashIn: n(r.cash_in),
        cashOut: n(r.cash_out),
        expectedCash: expected,
        countedCash: counted,
        difference:
          counted == null || expected == null ? null : counted - expected,
        ...metrics(r),
      };
    });
    const sum = (
      k:
        | 'salesCount'
        | 'grossSales'
        | 'discount'
        | 'voucher'
        | 'tax'
        | 'revenue'
        | 'cost'
        | 'grossProfit'
        | 'rounding'
        | 'voidCount',
    ) => items.reduce((a, r) => a + r[k], 0);
    if (page)
      return {
        ...range,
        timezone: tz,
        rows: items,
        ...(await this.shiftTotals(tenantId, inRange, page)),
      };
    return {
      ...range,
      timezone: tz,
      rows: items,
      totals: {
        shifts: items.length,
        salesCount: sum('salesCount'),
        grossSales: sum('grossSales'),
        discount: sum('discount'),
        voucher: sum('voucher'),
        tax: sum('tax'),
        revenue: sum('revenue'),
        cost: sum('cost'),
        grossProfit: sum('grossProfit'),
        rounding: sum('rounding'),
        voidCount: sum('voidCount'),
      },
    };
  }

  /**
   * A page of "Laporan kasir": the totals, the per-cashier panel, the cashier names and the row count over every shift
   * of the range, by the same rules as the whole report. The totals are one sum of the shifts' sales minus their voids.
   */
  private async shiftTotals(tenantId: string, inRange: SQL, page: PageArgs) {
    // Each shift's sales minus its voids, read through `sales (tenant_id, shift_id)` like the rows, summed here: the
    // totals are the sums of the rows of the whole report.
    const sums = (table: SQL, only: SQL = sql``) => sql`
      select count(*) as n, coalesce(sum(x.subtotal), 0) as gross_sales,
             coalesce(sum(x.discount), 0) as discount,
             coalesce(sum(x.voucher_discount), 0) as voucher, coalesce(sum(x.tax), 0) as tax,
             coalesce(sum(x.total), 0) as revenue, coalesce(sum(x.cost_total), 0) as cost,
             coalesce(sum(x.rounding), 0) as rounding
        from ${table} x
       where x.tenant_id = sh.tenant_id and x.shift_id = sh.id ${only}`;
    const shifts = await this.rows(sql`
      select sh.id, sh.actor_kind, sh.actor_id, st.name as staff_name, sh.closed_at is null as open,
             sh.expected_cash, sh.counted_cash,
             s.n - v.n as sales_count, s.gross_sales - v.gross_sales as gross_sales,
             s.discount - v.discount as discount, s.voucher - v.voucher as voucher,
             s.tax - v.tax as tax, s.revenue - v.revenue as revenue, s.cost - v.cost as cost,
             s.rounding - v.rounding as rounding, v.n as void_count
        from pos.shifts sh
        left join pos.staff st on st.tenant_id = sh.tenant_id and st.id = sh.actor_id
        cross join lateral (${sums(sql`pos.sales`, FINAL)}) s
        cross join lateral (${sums(sql`pos.sale_voids`)}) v
       where ${inRange}
       order by sh.opened_at, sh.id`);
    // The drawer difference as the rows show it: an open shift's expected cash is worked out, never stored.
    const rows = await Promise.all(
      shifts.map(async (r) => {
        const counted = r.counted_cash == null ? null : n(r.counted_cash);
        const expected =
          r.open && counted != null
            ? await this.shiftsService.expectedCashOf(
                this.db,
                tenantId,
                r.id as string,
              )
            : r.expected_cash == null
              ? null
              : n(r.expected_cash);
        return {
          cashier: cashierName(r),
          cashierId: r.actor_id as string,
          difference:
            counted == null || expected == null ? null : counted - expected,
        };
      }),
    );
    const each = shifts.map((r) => ({
      ...metrics(r),
      voidCount: n(r.void_count),
    }));
    const sum = (k: keyof (typeof each)[number]) =>
      each.reduce((a, r) => a + r[k], 0);
    return {
      totals: {
        shifts: rows.length,
        salesCount: sum('salesCount'),
        grossSales: sum('grossSales'),
        discount: sum('discount'),
        voucher: sum('voucher'),
        tax: sum('tax'),
        revenue: sum('revenue'),
        cost: sum('cost'),
        grossProfit: sum('grossProfit'),
        rounding: sum('rounding'),
        voidCount: sum('voidCount'),
      },
      ...pageFields(
        page,
        page.shiftCashier
          ? rows.filter((r) => r.cashierId === page.shiftCashier).length
          : rows.length,
      ),
      cashierNames: namesInOrder(rows.map((r) => r.cashier)),
      cashierSummary: cashierSummary(rows),
    };
  }

  /** Approved purchase lines by approval time (Lakasir ignored the store timezone here). */
  async purchasing(tenantId: string, range: DateRange, page?: PageArgs) {
    const tz = await this.timezone(tenantId);
    const { start, end } = this.bounds(range, tz);
    const where = sql`o.tenant_id = ${tenantId} and o.status = 'approved'
      and o.approved_at >= ${start} and o.approved_at < ${end}`;
    const win = page && pageWindow(page, ROW_CAP);
    const [lines, [t], [c]] = await Promise.all([
      this.rows(sql`
        select o.id as order_id, to_char(o.approved_at at time zone ${tz}, 'YYYY-MM-DD') as date,
               sup.name as supplier, p.sku, p.name, l.qty, l.unit_cost, l.qty * l.unit_cost as line_total
          from pos.purchase_order_lines l
          join pos.purchase_orders o on o.tenant_id = l.tenant_id and o.id = l.order_id
          join pos.suppliers sup on sup.tenant_id = o.tenant_id and sup.id = o.supplier_id
          join pos.products p on p.tenant_id = l.tenant_id and p.id = l.product_id
         where ${where}
         order by o.approved_at, o.id, l.id
         ${win ? sql`limit ${win.limit} offset ${win.offset}` : sql`limit ${ROW_CAP + 1}`}`),
      this.rows(sql`
        select count(distinct o.id) as orders, coalesce(sum(l.qty), 0) as qty,
               coalesce(sum(l.qty * l.unit_cost), 0) as total
          from pos.purchase_order_lines l
          join pos.purchase_orders o on o.tenant_id = l.tenant_id and o.id = l.order_id
         where ${where}`),
      // A page: the rows of the whole answer (it joins suppliers and products like the rows), up to the cap.
      page
        ? this.rows(sql`
            select count(*) as n from (
              select 1
                from pos.purchase_order_lines l
                join pos.purchase_orders o on o.tenant_id = l.tenant_id and o.id = l.order_id
                join pos.suppliers sup on sup.tenant_id = o.tenant_id and sup.id = o.supplier_id
                join pos.products p on p.tenant_id = l.tenant_id and p.id = l.product_id
               where ${where}
               limit ${ROW_CAP + 1}) y`)
        : Promise.resolve([{ n: 0 }]),
    ]);
    const whole = page ? n(c.n) : lines.length;
    return {
      ...range,
      timezone: tz,
      truncated: whole > ROW_CAP,
      rows: lines.slice(0, ROW_CAP).map((r) => ({
        orderId: r.order_id as string,
        date: r.date as string,
        supplier: r.supplier as string,
        sku: r.sku as string,
        name: r.name as string,
        qty: n(r.qty),
        unitCost: n(r.unit_cost),
        lineTotal: n(r.line_total),
      })),
      totals: { orders: n(t.orders), qty: n(t.qty), total: n(t.total) },
      ...(page && pageFields(page, Math.min(whole, ROW_CAP))),
    };
  }
}
