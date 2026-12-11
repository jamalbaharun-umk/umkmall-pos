import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { storeToday } from '../../common/store-day';
import type { Db } from '../../db/db.module';
import { InjectDb } from '../../db/db.module';
import { FINAL_SALE_STATUSES } from '../../db/schema';
import { InsightsService } from '../../insights/insights.service';
import { DashboardWidgetsService } from '../../reports/dashboard-widgets.service';
import { ReportsService } from '../../reports/reports.service';

/**
 * What Asisten otomatis knows about a store (A5, design 81), worked out by rules, without the AI. Only figures,
 * counts and product names: never a customer's name, phone number or note, never a staff name. These facts are
 * both what the screen shows and all the model is given to write its words from.
 */

export const ALERT_KINDS = [
  'stock_low',
  'kasbon_due',
  'sales_drop',
  'unsold_30',
  'cash_diff',
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

/** Alert kinds a cashier may see (design 81: stock and kasbon to collect only). */
export const TILL_ALERT_KINDS: readonly AlertKind[] = [
  'stock_low',
  'kasbon_due',
];

/** Yesterday's sales count as a drop when they are this many per cent under the 7 days before. */
export const SALES_DROP_PERCENT = 30;

export type DaySales = { day: string; sales: number };
export type StockRow = {
  name: string;
  onHand: number;
  unit: string;
  out: boolean;
};

export type SummaryFacts = {
  day: string;
  sales: number;
  /** Average of the 7 days before `day`; null when the store sold nothing then. */
  usual: number | null;
  changePercent: number | null;
  week: DaySales[];
  top: { name: string; qty: number; unit: string } | null;
  lowStock: { total: number; rows: StockRow[] };
  kasbonDue: { count: number; amount: number };
};

export type Alert =
  | { kind: 'stock_low'; total: number; rows: StockRow[] }
  | { kind: 'kasbon_due'; count: number; amount: number }
  | { kind: 'sales_drop'; sales: number; usual: number; dropPercent: number }
  | { kind: 'unsold_30'; total: number; names: string[] }
  | { kind: 'cash_diff'; shifts: number; amount: number };

export type PromoFacts = {
  candidates: {
    name: string;
    trend: string;
    soldLast30Days: number;
    marginPercent: number | null;
  }[];
};

const n = (v: unknown) => Number(v ?? 0);
const FINAL = sql.join(
  FINAL_SALE_STATUSES.map((st) => sql`${st}`),
  sql`, `,
);

@Injectable()
export class AutoFacts {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly widgets: DashboardWidgetsService,
    private readonly reports: ReportsService,
    private readonly insights: InsightsService,
  ) {}

  private async rows(q: ReturnType<typeof sql>) {
    return (await this.db.execute(q)) as unknown as Record<string, unknown>[];
  }

  /** Net sales (completed and voided receipts, less voids) of the 8 store days up to yesterday, oldest first. */
  async week(tenantId: string): Promise<DaySales[]> {
    const tz = await this.reports.timezone(tenantId);
    const today = storeToday(tenantId);
    const rows = await this.rows(sql`
      with days as (
        select (${today} - g)::date as day from generate_series(1, 8) g
      )
      select to_char(d.day, 'YYYY-MM-DD') as day,
             (select coalesce(sum(s.total - s.tax), 0) from pos.sales s
               where s.tenant_id = ${tenantId} and s.status in (${FINAL})
                 and s.paid_at >= (d.day::timestamp at time zone ${tz})
                 and s.paid_at < ((d.day + 1)::timestamp at time zone ${tz}))
           - (select coalesce(sum(v.total - v.tax), 0) from pos.sale_voids v
               where v.tenant_id = ${tenantId}
                 and v.created_at >= (d.day::timestamp at time zone ${tz})
                 and v.created_at < ((d.day + 1)::timestamp at time zone ${tz})) as sales
        from days d order by d.day`);
    return rows.map((r) => ({ day: r.day as string, sales: n(r.sales) }));
  }

  private async kasbonDue(tenantId: string) {
    const [r] = await this.rows(sql`
      select count(*) as n, coalesce(sum(rest), 0) as amount from pos.receivables
       where tenant_id = ${tenantId} and rest > 0 and cancelled_at is null
         and due_date <= ${storeToday(tenantId)}`);
    return { count: n(r.n), amount: n(r.amount) };
  }

  private async lowStock(tenantId: string) {
    const low = await this.widgets.lowStock(tenantId, 5);
    return {
      total: low.total,
      rows: low.rows.map((r) => ({
        name: r.name,
        onHand: r.onHand,
        unit: r.unit,
        out: r.status === 'out',
      })),
    };
  }

  async summary(tenantId: string): Promise<SummaryFacts> {
    const tz = await this.reports.timezone(tenantId);
    const today = storeToday(tenantId);
    const [week, lowStock, kasbonDue, [top]] = await Promise.all([
      this.week(tenantId),
      this.lowStock(tenantId),
      this.kasbonDue(tenantId),
      this.rows(sql`
        select p.name, p.unit, sum(l.base_qty) as qty
          from pos.sale_lines l
          join pos.sales s on s.tenant_id = l.tenant_id and s.id = l.sale_id
          join pos.products p on p.tenant_id = l.tenant_id and p.id = l.product_id
         where l.tenant_id = ${tenantId} and s.status = 'completed'
           and s.paid_at >= ((${today} - 1)::timestamp at time zone ${tz})
           and s.paid_at < (${today}::timestamp at time zone ${tz})
         group by p.id, p.name, p.unit
         order by qty desc, p.name limit 1`),
    ]);
    const y = week[week.length - 1];
    const before = week.slice(0, -1);
    const sum = before.reduce((a, d) => a + d.sales, 0);
    const usual = sum > 0 ? Math.round(sum / before.length) : null;
    return {
      day: y.day,
      sales: y.sales,
      usual,
      changePercent: usual
        ? Math.round(((y.sales - usual) * 100) / usual)
        : null,
      week: week.slice(1),
      top: top
        ? {
            name: top.name as string,
            qty: n(top.qty),
            unit: top.unit as string,
          }
        : null,
      lowStock,
      kasbonDue,
    };
  }

  /** The day's alerts among `kinds`, each only when there is something to act on. */
  async alerts(tenantId: string, kinds: readonly string[]): Promise<Alert[]> {
    const on = (k: AlertKind) => kinds.includes(k);
    const out: Alert[] = [];
    if (on('stock_low')) {
      const low = await this.lowStock(tenantId);
      if (low.total > 0) out.push({ kind: 'stock_low', ...low });
    }
    if (on('kasbon_due')) {
      const due = await this.kasbonDue(tenantId);
      if (due.count > 0) out.push({ kind: 'kasbon_due', ...due });
    }
    if (on('sales_drop')) {
      const week = await this.week(tenantId);
      const y = week[week.length - 1].sales;
      const before = week.slice(0, -1);
      const usual = Math.round(
        before.reduce((a, d) => a + d.sales, 0) / before.length,
      );
      if (usual > 0 && y * 100 < usual * (100 - SALES_DROP_PERCENT))
        out.push({
          kind: 'sales_drop',
          sales: y,
          usual,
          dropPercent: Math.round(((usual - y) * 100) / usual),
        });
    }
    if (on('unsold_30')) {
      const unsold = await this.reports.unsold(tenantId, { limit: 5 });
      if (unsold.total > 0)
        out.push({
          kind: 'unsold_30',
          total: unsold.total,
          names: unsold.rows.map((r) => r.name),
        });
    }
    if (on('cash_diff')) {
      const tz = await this.reports.timezone(tenantId);
      const today = storeToday(tenantId);
      const [r] = await this.rows(sql`
        select count(*) as n, coalesce(sum(abs(counted_cash - expected_cash)), 0) as amount
          from pos.shifts
         where tenant_id = ${tenantId} and counted_cash is not null and expected_cash is not null
           and counted_cash <> expected_cash
           and closed_at >= ((${today} - 1)::timestamp at time zone ${tz})
           and closed_at < (${today}::timestamp at time zone ${tz})`);
      if (n(r.n) > 0)
        out.push({ kind: 'cash_diff', shifts: n(r.n), amount: n(r.amount) });
    }
    return out;
  }

  async promo(tenantId: string): Promise<PromoFacts> {
    const c = await this.insights.promoCandidates(tenantId, 3);
    return {
      candidates: c.rows.map((r) => ({
        name: r.name,
        trend: r.trend,
        soldLast30Days: r.soldLast30Days,
        marginPercent: r.marginPercent,
      })),
    };
  }
}
