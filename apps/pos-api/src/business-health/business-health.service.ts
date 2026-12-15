import { Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import { FINAL_SALE_STATUSES } from '../db/schema';
import { metricText } from './metric-text';
import { ExpensesService } from '../expenses/expenses.service';
import { PurchasingService } from '../purchasing/purchasing.service';
import { pageFields, pageWindow, type PageArgs } from '../reports/report-page';
import { ReportsService } from '../reports/reports.service';
import {
  BAD_KASBON_DAYS,
  DEFINITIONS_VERSION,
  METRIC_LABELS,
  MIN_HISTORY_DAYS,
  OLD_STOCK_DAYS,
  RECENT_DAYS,
  STATUS_LABELS,
  THRESHOLDS,
  TREND_MONTHS,
  badKasbonStatus,
  completenessStatus,
  marginStatus,
  netProfitStatus,
  oldStockStatus,
  overallStatus,
  ratioBps,
  recordingDaysStatus,
  salesTrendStatus,
  type HealthStatus,
  type MetricKey,
} from './standard';

type Row = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0);
const FINAL_LIST = sql.raw(FINAL_SALE_STATUSES.map((s) => `'${s}'`).join(', '));

/** `YYYY-MM-DD` plus whole days, on the calendar (UTC arithmetic on a date only). */
export function addDays(day: string, days: number): string {
  const t = Date.parse(`${day}T00:00:00Z`) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}
export type HealthPeriod = 6 | 12 | 'all';
/** Months the statuses read, whatever period is shown (the margin is compared with this average). */
export const STATUS_MONTHS = 12;
/** "Sejak mulai pakai" shows at most this many complete months. */
export const MAX_MONTHS = 36;
/** Stock with no sale for this many days, shown as money held in stock. */
export const AGING_DAYS = [30, 60, 90, OLD_STOCK_DAYS] as const;

/** Complete months from the month of `from` to the month of `to` (same month = 0). */
export function monthsBetween(from: string, to: string): number {
  const y = Number(to.slice(0, 4)) - Number(from.slice(0, 4));
  return y * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
}

/** First day of the month `months` away from the month of `day`. */
export function monthStart(day: string, months = 0): string {
  const y = Number(day.slice(0, 4));
  const m = Number(day.slice(5, 7)) - 1 + months;
  const d = new Date(Date.UTC(y, m, 1));
  return d.toISOString().slice(0, 10);
}
/** ISO weekday of a `YYYY-MM-DD` (1 = Monday ... 7 = Sunday). */
const isoWeekday = (day: string) =>
  ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
/** Days of `[from, to]` that are not a regular closed day; 0 when `from` is after `to`. */
export function openDays(from: string, to: string, closed: number[]): number {
  let count = 0;
  for (let d = from; d <= to; d = addDays(d, 1))
    if (!closed.includes(isoWeekday(d))) count++;
  return count;
}
/** A Postgres integer[] literal of validated small integers. */
const intArray = (xs: number[]) =>
  sql.raw(`'{${xs.map((x) => Math.trunc(Number(x))).join(',')}}'::integer[]`);
const daysBetween = (from: string, to: string) =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000,
  );

export interface MonthFigures {
  month: string;
  from: string;
  to: string;
  /** The current month, counted up to today: shown, never used for a status. */
  partial: boolean;
  salesCount: number;
  revenue: number;
  cost: number;
  grossProfit: number;
  shrinkage: number;
  expenses: number;
  netProfit: number;
  marginBps: number | null;
  recordingDays: number;
  calendarDays: number;
  /** Calendar days less the store's regular closed days. */
  openDays: number;
}

export interface MetricResult {
  key: MetricKey;
  label: string;
  status: HealthStatus;
  statusLabel: string;
  basis: 'official' | 'pos';
  /** The figure the status is judged on: a share or change in bps, or null with not enough data. */
  valueBps: number | null;
  /** The big line and the line under it, in everyday words (`metric-text.ts`): the same on every surface. */
  value?: string;
  detail?: string;
}

/**
 * "Kesehatan usaha" (plan docs/plans/2026-12-08-001-feat-umk-1924-u5-business-health-plan.md). Read only, no
 * table of its own: every figure reuses a definition another report already uses (`salesTotals`, `shrinkage`,
 * expense totals, the kasbon book, FIFO batches), dated by `paid_at`, receipts only, voids as reversals on the
 * void's day. Every query filters the session's tenant.
 */
@Injectable()
export class BusinessHealthService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly reports: ReportsService,
    private readonly expenses: ExpensesService,
    private readonly purchasing: PurchasingService,
  ) {}

  private async rows(q: SQL): Promise<Row[]> {
    return [...(await this.db.execute(q))] as Row[];
  }

  /** One month's profit and loss, by the same sums as `ProfitLossService` (`reports/profit-loss`). */
  private async month(tenantId: string, tz: string, from: string, to: string) {
    const [sales, spent, shrinkage] = await Promise.all([
      this.reports.salesTotals(tenantId, tz, { from, to }),
      this.expenses.totals(tenantId, from, to),
      this.reports.shrinkage(tenantId, tz, { from, to }),
    ]);
    const revenue = sales.revenue - sales.tax;
    const grossProfit = sales.grossProfit;
    return {
      salesCount: sales.salesCount,
      revenue,
      cost: sales.cost,
      grossProfit,
      shrinkage,
      expenses: spent.expenses,
      netProfit: grossProfit - shrinkage - spent.expenses,
    };
  }

  /** The store's regular closed days (ISO weekdays), empty when none was set. */
  async closedWeekdays(tenantId: string): Promise<number[]> {
    const [r] = await this.rows(
      sql`select closed_weekdays from pos.report_settings where tenant_id = ${tenantId}`,
    );
    return ((r?.closed_weekdays as number[] | undefined) ?? []).map(Number);
  }

  /** Design 72 r2: the owner marks the store's regular closed days (Pengaturan toko). */
  async setClosedWeekdays(tenantId: string, days: number[]) {
    const list = [...new Set(days)].sort((a, b) => a - b);
    await this.db.execute(sql`
      insert into pos.report_settings (tenant_id, closed_weekdays) values (${tenantId}, ${intArray(list)})
      on conflict (tenant_id) do update set closed_weekdays = excluded.closed_weekdays`);
    return { closedWeekdays: list };
  }

  /** Open store days with at least one receipt, per month of `[from, to]`. */
  private async recordingDays(
    tenantId: string,
    tz: string,
    from: string,
    to: string,
    closed: number[],
  ) {
    const { start, end } = this.reports.bounds({ from, to }, tz);
    const rows = await this.rows(sql`
      select to_char(date_trunc('month', d), 'YYYY-MM') as month, count(*)::int as days
        from (select distinct (paid_at at time zone ${tz})::date as d from pos.sales
               where tenant_id = ${tenantId} and paid_at >= ${start} and paid_at < ${end}
                 and status in (${FINAL_LIST})) x
       where extract(isodow from d)::int <> all (${intArray(closed)})
       group by 1`);
    return new Map(rows.map((r) => [r.month as string, n(r.days)]));
  }

  /** The store's first receipt day, or null before its first sale. */
  private async firstSaleDay(
    tenantId: string,
    tz: string,
  ): Promise<string | null> {
    const [r] = await this.rows(sql`
      select to_char(min(paid_at) at time zone ${tz}, 'YYYY-MM-DD') as first
        from pos.sales where tenant_id = ${tenantId} and status in (${FINAL_LIST})`);
    return (r?.first as string | null) ?? null;
  }

  /** Stock at batch cost, and the part of it in products with no net sale for `days` store days. */
  private async stock(
    tenantId: string,
    tz: string,
    today: string,
    days = OLD_STOCK_DAYS,
  ) {
    const from = addDays(today, -(days - 1));
    const { start, end } = this.reports.bounds({ from, to: today }, tz);
    const [r] = await this.rows(sql`
      with v as (
        select p.id, p.created_at, sum(b.qty_remaining * b.unit_cost) as value
          from pos.products p
          join pos.stock_batches b on b.tenant_id = p.tenant_id and b.product_id = p.id
         where p.tenant_id = ${tenantId} and p.type = 'product' and p.deleted_at is null
         group by p.id
        having sum(b.qty_remaining) > 0),
      sold as (
        select x.product_id from ${this.reports.lineRows(tenantId, start, end)} x
         group by x.product_id having sum(x.base_qty) > 0)
      select coalesce(sum(v.value), 0) as total, count(*)::int as items,
             coalesce(sum(v.value) filter (
               where v.created_at < ${start} and v.id not in (select product_id from sold)), 0) as old,
             count(*) filter (where v.created_at < ${start} and v.id not in (select product_id from sold))::int as old_count
        from v`);
    return {
      value: n(r.total),
      items: n(r.items),
      oldValue: n(r.old),
      oldProducts: n(r.old_count),
    };
  }

  /**
   * Open kasbon by OJK kolektibilitas bucket of days past due (POJK 40/2019): not yet due (or no due date), 1-90,
   * 91-120, 121-180, above 180. Remaining = total - Σ the book, as the kasbon report; a voided kasbon is in none.
   */
  private async kasbon(tenantId: string, tz: string) {
    const today = sql`((now() at time zone ${tz})::date)`;
    const [r] = await this.rows(sql`
      with o as (
        select r.total - coalesce(p.paid, 0) as rest,
               case when r.due_date is not null and r.due_date < ${today} then ${today} - r.due_date else 0 end as late
          from pos.receivables r
          cross join lateral (
            select 1 from pos.sales s
             where s.tenant_id = r.tenant_id and s.id = r.sale_id and s.status in (${FINAL_LIST}) offset 0) s
          left join lateral (
            select sum(rp.amount) as paid from pos.receivable_payments rp
             where rp.tenant_id = r.tenant_id and rp.receivable_id = r.id) p on true
         where r.tenant_id = ${tenantId} and r.cancelled_at is null and r.total - coalesce(p.paid, 0) > 0)
      select coalesce(sum(rest), 0) as remaining, count(*)::int as open_count,
             coalesce(sum(rest) filter (where late = 0), 0) as current,
             coalesce(sum(rest) filter (where late between 1 and 90), 0) as late_1_90,
             coalesce(sum(rest) filter (where late between 91 and 120), 0) as late_91_120,
             coalesce(sum(rest) filter (where late between 121 and 180), 0) as late_121_180,
             coalesce(sum(rest) filter (where late > 180), 0) as late_over_180,
             count(*) filter (where late > 0)::int as late_count,
             count(*) filter (where late > ${BAD_KASBON_DAYS})::int as bad_count
        from o`);
    const remaining = n(r.remaining);
    const late =
      n(r.late_1_90) +
      n(r.late_91_120) +
      n(r.late_121_180) +
      n(r.late_over_180);
    const bad = n(r.late_91_120) + n(r.late_121_180) + n(r.late_over_180);
    return {
      remaining,
      openCount: n(r.open_count),
      late,
      lateCount: n(r.late_count),
      bad,
      badCount: n(r.bad_count),
      buckets: {
        current: n(r.current),
        late1To90: n(r.late_1_90),
        late91To120: n(r.late_91_120),
        late121To180: n(r.late_121_180),
        lateOver180: n(r.late_over_180),
      },
    };
  }

  /**
   * Average days from a kasbon's day to the day it was paid off, weighted by its total, for kasbon paid off in
   * `[from, to]` (the day of the payment that completed it). Null when none was paid off.
   */
  private async daysToPay(
    tenantId: string,
    tz: string,
    from: string,
    to: string,
  ) {
    const { start, end } = this.reports.bounds({ from, to }, tz);
    const [r] = await this.rows(sql`
      with settled as (
        select r.total, r.created_at,
               (select max(rp.created_at) from pos.receivable_payments rp
                 where rp.tenant_id = r.tenant_id and rp.receivable_id = r.id) as paid_off
          from pos.receivables r
         where r.tenant_id = ${tenantId} and r.cancelled_at is null
           and (select coalesce(sum(rp.amount), 0) from pos.receivable_payments rp
                 where rp.tenant_id = r.tenant_id and rp.receivable_id = r.id) >= r.total)
      select coalesce(sum(total * ((paid_off at time zone ${tz})::date - (created_at at time zone ${tz})::date)), 0) as weighted,
             coalesce(sum(total), 0) as weight, count(*)::int as n
        from settled where paid_off >= ${start} and paid_off < ${end}`);
    const weight = n(r.weight);
    return {
      days: weight > 0 ? Math.round(n(r.weighted) / weight) : null,
      settledCount: n(r.n),
    };
  }

  /** The last `RECENT_DAYS`: revenue by kind of payment method, sales lines without a cost, voids, manual prices. */
  private async dataQuality(
    tenantId: string,
    tz: string,
    from: string,
    to: string,
  ) {
    const { start, end } = this.reports.bounds({ from, to }, tz);
    const [r] = await this.rows(sql`
      select coalesce(sum(s.total - s.tax), 0) as revenue,
             coalesce(sum(s.total - s.tax) filter (where m.is_cash), 0) as cash,
             coalesce(sum(s.total - s.tax) filter (where m.is_debit), 0) as debit,
             coalesce(sum(s.total - s.tax) filter (where m.is_wallet), 0) as wallet,
             coalesce(sum(s.total - s.tax) filter (where m.is_online), 0) as online,
             coalesce(sum(s.total - s.tax) filter (where m.is_credit), 0) as credit,
             count(*) filter (where s.override_by is not null)::int as manual_price,
             count(*)::int as sales
        from pos.sales s
        join pos.payment_methods m on m.tenant_id = s.tenant_id and m.id = s.payment_method_id
       where s.tenant_id = ${tenantId} and s.paid_at >= ${start} and s.paid_at < ${end}
         and s.status in (${FINAL_LIST})`);
    const [l] = await this.rows(sql`
      select coalesce(sum(x.line_total - x.discount), 0) as sales,
             coalesce(sum(x.line_total - x.discount) filter (where x.cost_total = 0 and x.line_total > 0), 0) as no_cost
        from ${this.reports.lineRows(tenantId, start, end)} x`);
    const [v] = await this.rows(sql`
      select count(*)::int as n from pos.sale_voids
       where tenant_id = ${tenantId} and created_at >= ${start} and created_at < ${end}`);
    return {
      revenueByMethod: {
        cash: n(r.cash),
        debit: n(r.debit),
        wallet: n(r.wallet),
        online: n(r.online),
        kasbon: n(r.credit),
      },
      revenue: n(r.revenue),
      salesCount: n(r.sales),
      manualPriceCount: n(r.manual_price),
      voidCount: n(v.n),
      lineSales: n(l.sales),
      noCostSales: n(l.no_cost),
    };
  }

  /** Store cash (the store ledger, outside the drawers) as of now. */
  private async storeCash(tenantId: string) {
    const [r] = await this.rows(sql`
      select coalesce(sum(amount) filter (where direction = 'in'), 0)
           - coalesce(sum(amount) filter (where direction = 'out'), 0) as balance
        from pos.store_cash_entries where tenant_id = ${tenantId}`);
    return n(r.balance);
  }

  /** Products sold in `[from, to]` whose net sales are below their cost (a loss on every sale). */
  private async lossProducts(
    tenantId: string,
    tz: string,
    from: string,
    to: string,
  ) {
    const { start, end } = this.reports.bounds({ from, to }, tz);
    const [r] = await this.rows(sql`
      select count(*)::int as n from (
        select x.product_id from ${this.reports.lineRows(tenantId, start, end)} x
         group by x.product_id
        having sum(x.line_total - x.discount) > 0 and sum(x.line_total - x.discount) < sum(x.cost_total)) g`);
    return n(r.n);
  }

  /**
   * The whole report. `months` complete months before the current one, plus the current month so far (partial).
   * Statuses use complete months only.
   */
  async report(tenantId: string, period: HealthPeriod) {
    const [tz, today] = await Promise.all([
      this.reports.timezone(tenantId),
      this.expenses.today(tenantId),
    ]);
    const [firstDay, closed] = await Promise.all([
      this.firstSaleDay(tenantId, tz),
      this.closedWeekdays(tenantId),
    ]);
    // "Sejak mulai pakai": every complete month since the first sale, at most MAX_MONTHS.
    const months =
      period === 'all'
        ? firstDay
          ? Math.min(MAX_MONTHS, monthsBetween(firstDay, today))
          : 0
        : period;
    // Statuses always read the last STATUS_MONTHS complete months, whatever period the screen shows.
    const span = Math.max(months, STATUS_MONTHS);
    const windowFrom = monthStart(today, -months);
    const spanFrom = monthStart(today, -span);
    const monthList = Array.from({ length: span + 1 }, (_, i) => {
      const from = monthStart(today, i - span);
      const partial = i === span;
      const to = partial ? today : addDays(monthStart(today, i - span + 1), -1);
      return { month: from.slice(0, 7), from, to, partial };
    });
    const recentFrom = addDays(today, -(RECENT_DAYS - 1));
    const [
      figures,
      recording,
      aging,
      kasbon,
      pay,
      quality,
      cash,
      payable,
      losses,
      recentSales,
    ] = await Promise.all([
      Promise.all(monthList.map((m) => this.month(tenantId, tz, m.from, m.to))),
      this.recordingDays(tenantId, tz, spanFrom, today, closed),
      Promise.all(AGING_DAYS.map((d) => this.stock(tenantId, tz, today, d))),
      this.kasbon(tenantId, tz),
      this.daysToPay(tenantId, tz, windowFrom, today),
      this.dataQuality(tenantId, tz, recentFrom, today),
      this.storeCash(tenantId),
      this.purchasing.summary(tenantId),
      this.lossProducts(tenantId, tz, windowFrom, today),
      this.reports.salesTotals(tenantId, tz, { from: recentFrom, to: today }),
    ]);
    const stock = aging[aging.length - 1];
    const rows: MonthFigures[] = monthList.map((m, i) => {
      // A month before the store's first sale counts no calendar days (it is not a day the store skipped).
      const calFrom = firstDay && firstDay > m.from ? firstDay : m.from;
      const calendarDays =
        !firstDay || firstDay > m.to ? 0 : daysBetween(calFrom, m.to) + 1;
      return {
        ...m,
        ...figures[i],
        marginBps: ratioBps(figures[i].grossProfit, figures[i].revenue),
        recordingDays: recording.get(m.month) ?? 0,
        calendarDays,
        openDays: calendarDays === 0 ? 0 : openDays(calFrom, m.to, closed),
      };
    });

    const historyDays = firstDay ? daysBetween(firstDay, today) + 1 : 0;
    const enoughHistory = historyDays >= MIN_HISTORY_DAYS;
    // Complete months the store traded in, within the status window, newest last.
    const traded = rows
      .slice(-(STATUS_MONTHS + 1))
      .filter((r) => !r.partial && r.calendarDays > 0);
    // Whole months only (design 72: "6 bulan terakhir, sampai 30 Nov"); the current month is not shown yet.
    const shown = months === 0 ? [] : rows.slice(-(months + 1), -1);
    const lastMonthEnd = addDays(monthStart(today), -1);
    const sum = (rs: MonthFigures[], k: 'revenue' | 'grossProfit') =>
      rs.reduce((a, r) => a + r[k], 0);

    const lastThree = traded.slice(-3);
    const prevThree = traded.slice(-6, -3);
    const trendChange =
      traded.length >= TREND_MONTHS
        ? ratioBps(
            sum(lastThree, 'revenue') - sum(prevThree, 'revenue'),
            sum(prevThree, 'revenue'),
          )
        : null;
    const recentMargin =
      lastThree.length === 3
        ? ratioBps(sum(lastThree, 'grossProfit'), sum(lastThree, 'revenue'))
        : null;
    const averageMargin = ratioBps(
      sum(traded, 'grossProfit'),
      sum(traded, 'revenue'),
    );
    const marginDrop =
      traded.length >= TREND_MONTHS &&
      recentMargin != null &&
      averageMargin != null
        ? averageMargin - recentMargin
        : null;

    const recordingFrom =
      firstDay && firstDay > recentFrom ? firstDay : recentFrom;
    const recordingCalendar = firstDay
      ? openDays(recordingFrom, today, closed)
      : 0;
    const [recentRecording] = await this.rows(sql`
      select count(distinct d)::int as days from (
        select (paid_at at time zone ${tz})::date as d from pos.sales
         where tenant_id = ${tenantId} and status in (${FINAL_LIST})
           and paid_at >= ${this.reports.bounds({ from: recordingFrom, to: today }, tz).start}) x
       where extract(isodow from d)::int <> all (${intArray(closed)})`);
    // Shown with any history (V3-72b-01); the status is still gated below.
    const recordingShare = ratioBps(
      n(recentRecording?.days),
      recordingCalendar,
    );

    const badShare = ratioBps(kasbon.bad, kasbon.remaining);
    const oldShare = ratioBps(stock.oldValue, stock.value);
    const missing = ratioBps(quality.noCostSales, quality.lineSales);
    const withCostShare = missing == null ? null : 10000 - missing;
    const gate = (s: HealthStatus) => (enoughHistory ? s : 'not_enough_data');

    const metric = (
      key: MetricKey,
      status: HealthStatus,
      valueBps: number | null,
    ): MetricResult => ({
      key,
      label: METRIC_LABELS[key],
      status,
      statusLabel: STATUS_LABELS[status],
      basis: THRESHOLDS[key].basis,
      valueBps,
    });
    const metrics: MetricResult[] = [
      metric('sales_trend', gate(salesTrendStatus(trendChange)), trendChange),
      metric(
        'net_profit',
        gate(netProfitStatus(lastThree.map((r) => r.netProfit))),
        null,
      ),
      metric(
        'margin',
        gate(marginStatus(marginDrop, recentMargin)),
        marginDrop,
      ),
      metric(
        'old_stock',
        gate(oldStockStatus(oldShare, stock.value, stock.items)),
        oldShare,
      ),
      metric(
        'bad_kasbon',
        gate(badKasbonStatus(badShare, kasbon.remaining, kasbon.openCount)),
        badShare,
      ),
      metric(
        'recording_days',
        gate(recordingDaysStatus(recordingShare)),
        recordingShare,
      ),
      metric(
        'record_completeness',
        gate(completenessStatus(withCostShare)),
        withCostShare,
      ),
    ];
    const overall = overallStatus(metrics.map((m) => m.status));
    const cogsPerDay = recentSales.cost / RECENT_DAYS;

    const result = {
      definitionsVersion: DEFINITIONS_VERSION,
      timezone: tz,
      today,
      from: windowFrom,
      to: lastMonthEnd,
      months,
      period,
      overall,
      overallLabel: STATUS_LABELS[overall],
      history: {
        firstSaleDay: firstDay,
        days: historyDays,
        enough: enoughHistory,
        daysUntilEnough: Math.max(0, MIN_HISTORY_DAYS - historyDays),
        // KUR Mikro asks for a business active at least 6 months.
        sixMonths:
          firstDay != null &&
          firstDay <= monthStart(today, -6).slice(0, 8) + today.slice(8),
      },
      metrics,
      monthly: shown,
      totals: {
        revenue: shown.reduce((a, r) => a + r.revenue, 0),
        grossProfit: shown.reduce((a, r) => a + r.grossProfit, 0),
        netProfit: shown.reduce((a, r) => a + r.netProfit, 0),
        marginBps: ratioBps(
          shown.reduce((a, r) => a + r.grossProfit, 0),
          shown.reduce((a, r) => a + r.revenue, 0),
        ),
      },
      // What the statuses read, so a screen can say it in words.
      basis: {
        statusMonths: STATUS_MONTHS,
        lastThree: lastThree.map((r) => ({
          month: r.month,
          netProfit: r.netProfit,
        })),
        recentRevenue:
          lastThree.length === 3 ? sum(lastThree, 'revenue') : null,
        previousRevenue:
          prevThree.length === 3 ? sum(prevThree, 'revenue') : null,
      },
      margin: {
        recentBps: recentMargin,
        averageBps: averageMargin,
        lossProducts: losses,
      },
      stock: {
        value: stock.value,
        items: stock.items,
        oldValue: stock.oldValue,
        oldProducts: stock.oldProducts,
        oldDays: OLD_STOCK_DAYS,
        aging: AGING_DAYS.map((days, i) => ({
          days,
          value: aging[i].oldValue,
          products: aging[i].oldProducts,
        })),
        // Days the stock lasts at the cost of goods sold of the last RECENT_DAYS (ending stock ÷ daily COGS).
        daysOfStock:
          cogsPerDay > 0 ? Math.round(stock.value / cogsPerDay) : null,
      },
      kasbon: {
        ...kasbon,
        badDays: BAD_KASBON_DAYS,
        averageDaysToPay: pay.days,
        settledCount: pay.settledCount,
      },
      recording: {
        days: n(recentRecording?.days),
        openDays: recordingCalendar,
        windowDays: RECENT_DAYS,
        closedWeekdays: closed,
      },
      dataQuality: { ...quality, windowDays: RECENT_DAYS },
      position: {
        asOf: today,
        storeCash: cash,
        stock: stock.value,
        kasbon: kasbon.remaining,
        supplierDebt: payable.total,
      },
    };
    return {
      ...result,
      metrics: result.metrics.map((m) => ({
        ...m,
        ...metricText(m, result, period),
      })),
    };
  }

  /**
   * "Untung tiap produk": gross profit per product over the period shown, the largest first, one page. A product with
   * sales but no cost on some line is `costMissing` (its profit would be overstated); a loss is sales below cost.
   */
  async products(tenantId: string, period: HealthPeriod, page: PageArgs) {
    const [tz, today] = await Promise.all([
      this.reports.timezone(tenantId),
      this.expenses.today(tenantId),
    ]);
    const firstDay = await this.firstSaleDay(tenantId, tz);
    const months =
      period === 'all'
        ? firstDay
          ? Math.min(MAX_MONTHS, monthsBetween(firstDay, today))
          : 0
        : period;
    const from = monthStart(today, -months);
    const to = addDays(monthStart(today), -1);
    const { start, end } = this.reports.bounds({ from, to }, tz);
    const win = pageWindow(page);
    const rows = await this.rows(sql`
      with g as materialized (
        select p.id, p.name, sum(x.line_total - x.discount) as sales, sum(x.cost_total) as cost,
               bool_or(x.cost_total = 0 and x.line_total > 0) as cost_missing
          from ${this.reports.lineRows(tenantId, start, end)} x
          join pos.products p on p.tenant_id = ${tenantId} and p.id = x.product_id
         group by p.id
        having sum(x.line_total - x.discount) <> 0 or sum(x.cost_total) <> 0),
      t as (select count(*) as row_count from g)
      select t.row_count, r.* from t
        left join lateral (
          select g.* from g order by g.sales - g.cost desc, g.name, g.id
           limit ${win.limit} offset ${win.offset}) r on true`);
    return {
      from,
      to,
      months,
      rows: rows
        .filter((r) => r.id != null)
        .map((r) => ({
          productId: r.id as string,
          name: r.name as string,
          sales: n(r.sales),
          cost: n(r.cost),
          grossProfit: n(r.sales) - n(r.cost),
          marginBps: ratioBps(n(r.sales) - n(r.cost), n(r.sales)),
          costMissing: r.cost_missing === true,
        })),
      ...pageFields(page, n(rows[0]?.row_count)),
    };
  }

  /**
   * G4a "Modal usaha" (plan 2026-12-15-004): how many whole months of sales the store has recorded (the Rapor usaha
   * says the same), and last whole month's profit after store costs, for the instalment-to-profit sentence.
   */
  async financingFacts(tenantId: string) {
    const [tz, today] = await Promise.all([
      this.reports.timezone(tenantId),
      this.expenses.today(tenantId),
    ]);
    const firstDay = await this.firstSaleDay(tenantId, tz);
    const from = monthStart(today, -1);
    const last = await this.month(
      tenantId,
      tz,
      from,
      addDays(monthStart(today), -1),
    );
    return {
      recordedMonths: firstDay ? monthsBetween(firstDay, today) : 0,
      lastMonth: from.slice(0, 7),
      lastMonthProfit: last.netProfit,
    };
  }

  /** The dashboard card: the same figures as the page, so it says the same sentences, without the monthly rows. */
  async summary(tenantId: string) {
    const r = await this.report(tenantId, 6);
    return {
      ...r,
      monthly: undefined,
      margin: {
        recentBps: r.margin.recentBps,
        averageBps: r.margin.averageBps,
      },
    };
  }
}
