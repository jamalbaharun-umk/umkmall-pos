import { Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { storeToday } from '../common/store-day';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import { FINAL_SALE_STATUSES } from '../db/schema';
import { RecipesService } from '../recipes/recipes.service';
import { DashboardWidgetsService } from '../reports/dashboard-widgets.service';
import { ReportsService } from '../reports/reports.service';
import type { GoalOutcomeQuery } from './insights.schemas';

type Row = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0);
/** Whole rupiah, half up (an average of integer amounts). */
const rupiahAvg = (sum: number, count: number) =>
  count > 0 ? Math.round(sum / count) : 0;
const oneDecimal = (x: number) => Math.round(x * 10) / 10;
/** Change of `after` against `before` in percent, one decimal; null when there is nothing to compare with. */
const change = (before: number, after: number) =>
  before > 0 ? oneDecimal(((after - before) * 100) / before) : null;
/** Receipts (completed and voided) for the daily target, which follows the dashboard: sales minus voids. */
const FINAL_LIST = sql.join(
  FINAL_SALE_STATUSES.map((st) => sql`${st}`),
  sql`, `,
);
const dayCount = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

/** Monthly revenue bands (revenue without tax, last 30 days): coarse on purpose, the agent needs a size, not a figure. */
export const REVENUE_BANDS = [
  { key: 'under_10m', below: 10_000_000, label: 'di bawah Rp10 juta' },
  { key: '10m_50m', below: 50_000_000, label: 'Rp10 juta sampai Rp50 juta' },
  {
    key: '50m_150m',
    below: 150_000_000,
    label: 'Rp50 juta sampai Rp150 juta',
  },
  {
    key: '150m_400m',
    below: 400_000_000,
    label: 'Rp150 juta sampai Rp400 juta',
  },
  { key: 'over_400m', below: Infinity, label: 'Rp400 juta atau lebih' },
] as const;
export const revenueBand = (revenue: number) =>
  REVENUE_BANDS.find((b) => revenue < b.below)!;

/** Days the promo ranking looks back over, split in two halves for the trend. */
export const PROMO_WINDOW_DAYS = 30;
export const EXPIRING_ALERT_DAYS = 7;
const ALERT_ROWS = 10;

/**
 * Reads for UMKMall V3 (New Teman AI): how a goal's period compares with the one before it, what needs the owner
 * today, which products are worth promoting, and the shape of the business. Every figure counts COMPLETED sales
 * only, a subset of FINAL_SALE_STATUSES (a voided sale is left out of every window, an awaiting or cancelled one is
 * not a sale), dated by `paid_at` in the store's timezone, like the reports. The daily target alone follows the
 * dashboard (receipts minus voids done today).
 */
@Injectable()
export class InsightsService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly reports: ReportsService,
    private readonly widgets: DashboardWidgetsService,
    private readonly recipes: RecipesService,
  ) {}

  private async rows(q: SQL): Promise<Row[]> {
    return [...(await this.db.execute(q))] as Row[];
  }

  /**
   * V3-07 `voucher_report`: each voucher used in the window (or every live voucher with `all`), with its uses,
   * the discount it gave and the revenue without tax of those sales. Completed sales only, dated by `paid_at`;
   * `kuotaLeft` is the uses still open now (a void gives its use back).
   */
  async voucherReport(
    tenantId: string,
    q: { from: string; to: string; code?: string },
  ) {
    const tz = await this.reports.timezone(tenantId);
    const { start, end } = this.reports.bounds(q, tz);
    const byCode = q.code ? sql`and lower(v.code) = lower(${q.code})` : sql``;
    const rows = await this.rows(sql`
      select v.id, v.code, v.name, v.type, v.nominal, v.kuota, v.start_date, v.expired,
             v.minimal_buying, v.deleted_at is not null as deleted,
             count(s.id) as uses,
             coalesce(sum(s.voucher_discount), 0) as discount,
             coalesce(sum(s.total - s.tax), 0) as revenue
        from pos.vouchers v
        left join pos.sales s
          on s.tenant_id = v.tenant_id and s.voucher_id = v.id and s.status = 'completed'
         and s.paid_at >= ${start} and s.paid_at < ${end}
       where v.tenant_id = ${tenantId} ${byCode}
         and (v.deleted_at is null or s.id is not null)
       group by v.id
       order by count(s.id) desc, v.code`);
    const vouchers = rows
      .map((r) => {
        const uses = n(r.uses);
        const revenue = n(r.revenue);
        return {
          id: r.id as string,
          code: r.code as string,
          name: r.name as string,
          type: r.type as string,
          nominal: n(r.nominal),
          minimalBuying: n(r.minimal_buying),
          startDate: String(r.start_date),
          expired: String(r.expired),
          kuotaLeft: n(r.kuota),
          deleted: r.deleted === true,
          uses,
          discountGiven: n(r.discount),
          revenue,
          averageOrder: rupiahAvg(revenue, uses),
        };
      })
      .filter((v) => v.uses > 0 || !v.deleted);
    const sum = (k: 'uses' | 'discountGiven' | 'revenue') =>
      vouchers.reduce((t, v) => t + v[k], 0);
    return {
      from: q.from,
      to: q.to,
      totals: {
        uses: sum('uses'),
        discountGiven: sum('discountGiven'),
        revenue: sum('revenue'),
      },
      vouchers,
      unknowns: [
        'Hanya penjualan selesai di POS, menurut tanggal bayar; struk yang dibatalkan tidak dihitung.',
        'Omzet tanpa pajak dari penjualan yang memakai voucher, bukan untung.',
      ],
    };
  }

  private async windowMetrics(
    tenantId: string,
    tz: string,
    from: string,
    to: string,
    q: GoalOutcomeQuery,
  ) {
    const { start, end } = this.reports.bounds({ from, to }, tz);
    const byVoucher = q.voucherCode
      ? sql`and s.voucher_id in (select v.id from pos.vouchers v
              where v.tenant_id = ${tenantId} and lower(v.code) = lower(${q.voucherCode}))`
      : sql``;
    const scoped = !!(q.productIds?.length || q.categoryId);
    const lineScope = q.productIds?.length
      ? sql`and l.product_id in (${sql.join(
          q.productIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})`
      : q.categoryId
        ? sql`and p.category_id = ${q.categoryId}::uuid`
        : sql``;
    const [r] = await this.rows(sql`
      with base as (
        select s.id, s.member_id, s.total - s.tax as amount
          from pos.sales s
         where s.tenant_id = ${tenantId} and s.status = 'completed'
           and s.paid_at >= ${start} and s.paid_at < ${end} ${byVoucher}
      ), lines as (
        select l.sale_id, l.base_qty, l.line_total - l.discount as amount
          from pos.sale_lines l
          join base b on b.id = l.sale_id
          join pos.products p on p.tenant_id = l.tenant_id and p.id = l.product_id
         where l.tenant_id = ${tenantId} ${lineScope}
      ), picked as (
        select * from base ${scoped ? sql`where id in (select sale_id from lines)` : sql``}
      )
      select (select count(*) from picked) as orders,
             ${scoped ? sql`(select coalesce(sum(amount), 0) from lines)` : sql`(select coalesce(sum(amount), 0) from picked)`} as revenue,
             (select coalesce(sum(base_qty), 0) from lines) as items,
             (select count(distinct member_id) from picked) as customers,
             (select count(*) from picked where member_id is not null) as member_orders,
             (select count(distinct pk.member_id) from picked pk
               where pk.member_id is not null
                 and not exists (select 1 from pos.sales o
                                  where o.tenant_id = ${tenantId} and o.member_id = pk.member_id
                                    and o.status = 'completed' and o.paid_at < ${start})) as new_customers`);
    const days = dayCount(from, to);
    const orders = n(r.orders);
    const revenue = n(r.revenue);
    const items = n(r.items);
    const customers = n(r.customers);
    const newCustomers = n(r.new_customers);
    return {
      from,
      to,
      days,
      orders,
      revenue,
      averageOrder: rupiahAvg(revenue, orders),
      itemsSold: items,
      customers,
      newCustomers,
      returningCustomers: customers - newCustomers,
      ordersWithoutCustomer: orders - n(r.member_orders),
      perDay: {
        orders: oneDecimal(orders / days),
        revenue: rupiahAvg(revenue, days),
        itemsSold: oneDecimal(items / days),
      },
    };
  }

  /** V3-01: the goal's period against the one before it, with what the figures cannot know. */
  async goalOutcome(tenantId: string, q: GoalOutcomeQuery) {
    const tz = await this.reports.timezone(tenantId);
    const [before, after, [t]] = await Promise.all([
      this.windowMetrics(tenantId, tz, q.beforeFrom, q.beforeTo, q),
      this.windowMetrics(tenantId, tz, q.afterFrom, q.afterTo, q),
      this.rows(sql`select ${storeToday(tenantId)}::text as today`),
    ]);
    const unknowns = [
      'Penjualan di luar POS (marketplace, titip jual, transfer yang tidak dicatat) tidak terhitung.',
      'Naik atau turun belum tentu karena goal: musim, harga, stok dan hari libur juga berpengaruh.',
    ];
    if (q.afterTo >= (t.today as string))
      unknowns.push(
        'Periode sesudah belum selesai, jadi angkanya masih bisa bertambah.',
      );
    if (before.days !== after.days)
      unknowns.push(
        'Panjang dua periode berbeda: bandingkan angka per hari (perDay).',
      );
    if (after.ordersWithoutCustomer > 0)
      unknowns.push(
        `${after.ordersWithoutCustomer} dari ${after.orders} pesanan periode sesudah tidak mencatat pelanggan, jadi pelanggan baru dan kembali hanya dari pesanan yang mencatatnya.`,
      );
    return {
      timezone: tz,
      scope: {
        productIds: q.productIds ?? null,
        categoryId: q.categoryId ?? null,
        voucherCode: q.voucherCode ?? null,
      },
      counts:
        'Penjualan selesai saja, menurut tanggal dibayar; penjualan yang dibatalkan tidak dihitung. Omzet tanpa pajak, sesudah diskon.',
      before,
      after,
      // On the unrounded per-day figures: the rounded ones are for reading only.
      change: {
        ordersPerDay: change(
          before.orders / before.days,
          after.orders / after.days,
        ),
        revenuePerDay: change(
          before.revenue / before.days,
          after.revenue / after.days,
        ),
        itemsSoldPerDay: change(
          before.itemsSold / before.days,
          after.itemsSold / after.days,
        ),
        averageOrder: change(before.averageOrder, after.averageOrder),
        customers: change(before.customers, after.customers),
      },
      unknowns,
    };
  }

  /** V3-02: what needs the owner today. Ids, figures and product names; never a customer's name or phone. */
  async alerts(tenantId: string) {
    const today = storeToday(tenantId);
    const tz = await this.reports.timezone(tenantId);
    const dayStart = sql`((${today})::timestamp at time zone ${tz})`;
    const [low, expiring, costs, kasbon, [target], shifts, [waiting]] =
      await Promise.all([
        this.widgets.lowStock(tenantId, ALERT_ROWS),
        this.widgets.expiring(tenantId, EXPIRING_ALERT_DAYS, ALERT_ROWS),
        this.recipes.alerts(tenantId, ALERT_ROWS),
        this.rows(sql`
          select r.id, r.rest, r.due_date::text as due_date, (${today} - r.due_date)::int as days_late
            from pos.receivables r
           where r.tenant_id = ${tenantId} and r.rest > 0 and r.cancelled_at is null and r.due_date < ${today}
           order by r.due_date, r.id`),
        this.rows(sql`
          select (select daily_target from pos.sales_settings where tenant_id = ${tenantId}) as target,
                 (select coalesce(sum(s.total - s.tax), 0) from pos.sales s
                   where s.tenant_id = ${tenantId} and s.status in (${FINAL_LIST}) and s.paid_at >= ${dayStart})
               - (select coalesce(sum(v.total - v.tax), 0) from pos.sale_voids v
                   where v.tenant_id = ${tenantId} and v.created_at >= ${dayStart}) as today_sales`),
        this.rows(sql`
          select id, to_char(opened_at at time zone ${tz}, 'YYYY-MM-DD') as opened_on
            from pos.shifts
           where tenant_id = ${tenantId} and closed_at is null and opened_at < ${dayStart}
           order by opened_at`),
        this.rows(sql`
          select count(*) as n from pos.sales
           where tenant_id = ${tenantId} and status = 'awaiting_payment'`),
      ]);
    const alerts: {
      kind: string;
      severity: 'high' | 'medium' | 'info';
      count: number;
      message: string;
      items: unknown[];
    }[] = [];
    const outRows = low.rows.filter((r) => r.status === 'out');
    const lowRows = low.rows.filter((r) => r.status === 'low');
    const stockItem = (r: (typeof low.rows)[number]) => ({
      productId: r.productId,
      name: r.name,
      onHand: r.onHand,
      threshold: r.threshold,
      unit: r.unit,
    });
    if (low.out > 0)
      alerts.push({
        kind: 'stock_out',
        severity: 'high',
        count: low.out,
        message: `${low.out} produk habis.`,
        items: outRows.map(stockItem),
      });
    if (low.low > 0)
      alerts.push({
        kind: 'stock_low',
        severity: 'medium',
        count: low.low,
        message: `${low.low} produk stoknya menipis.`,
        items: lowRows.map(stockItem),
      });
    if (expiring.total > 0)
      alerts.push({
        kind: 'expiring',
        severity: expiring.expired > 0 ? 'high' : 'medium',
        count: expiring.total,
        message:
          expiring.expired > 0
            ? `${expiring.total} produk segera kedaluwarsa, ${expiring.expired} sudah lewat tanggal.`
            : `${expiring.total} produk kedaluwarsa dalam ${EXPIRING_ALERT_DAYS} hari.`,
        items: expiring.rows,
      });
    if (costs.total > 0)
      alerts.push({
        kind: 'cost_rise',
        severity: 'medium',
        count: costs.total,
        message: `Biaya bahan ${costs.total} produk naik ${costs.thresholdPercent}% atau lebih dari harga modalnya.`,
        items: costs.rows.map((c) => ({
          productId: c.product.id,
          name: c.product.name,
          previousCost: c.previousCost,
          costPerPortion: c.costPerPortion,
          sellingPrice: c.sellingPrice,
          risePercent: oneDecimal(c.risePermille / 10),
        })),
      });
    if (kasbon.length > 0) {
      const rest = kasbon.reduce((a, r) => a + n(r.rest), 0);
      alerts.push({
        kind: 'kasbon_overdue',
        severity: 'medium',
        count: kasbon.length,
        message: `${kasbon.length} kasbon lewat jatuh tempo, sisa Rp${rest.toLocaleString('id-ID')}.`,
        items: kasbon.slice(0, ALERT_ROWS).map((r) => ({
          receivableId: r.id as string,
          rest: n(r.rest),
          dueDate: r.due_date as string,
          daysLate: n(r.days_late),
        })),
      });
    }
    if (shifts.length > 0)
      alerts.push({
        kind: 'shift_left_open',
        severity: 'medium',
        count: shifts.length,
        message: `${shifts.length} sesi kasir dari hari sebelumnya belum ditutup.`,
        items: shifts.map((s) => ({
          shiftId: s.id as string,
          openedOn: s.opened_on as string,
        })),
      });
    if (n(waiting.n) > 0)
      alerts.push({
        kind: 'awaiting_payment',
        severity: 'medium',
        count: n(waiting.n),
        message: `${n(waiting.n)} penjualan masih menunggu pembayaran.`,
        items: [],
      });
    if (target.target != null) {
      const goal = n(target.target);
      const sold = n(target.today_sales);
      const percent =
        goal > 0 ? Math.max(0, Math.floor((sold * 100) / goal)) : 0;
      alerts.push({
        kind: 'daily_target',
        severity: 'info',
        count: percent >= 100 ? 0 : 1,
        message:
          percent >= 100
            ? `Target harian tercapai (${percent}%).`
            : `Penjualan hari ini ${percent}% dari target harian.`,
        items: [{ target: goal, today: sold, percent }],
      });
    }
    const [d] = await this.rows(sql`select ${today}::text as today`);
    return {
      date: d.today as string,
      total: alerts.filter((a) => a.severity !== 'info').length,
      alerts,
    };
  }

  /** V3-03: sellable products worth promoting, best first, each with its reasons. */
  async promoCandidates(tenantId: string, limit: number) {
    const today = storeToday(tenantId);
    const tz = await this.reports.timezone(tenantId);
    const half = PROMO_WINDOW_DAYS / 2;
    const at = (daysAgo: number) =>
      sql`((${today} - ${daysAgo}::int)::timestamp at time zone ${tz})`;
    const rows = await this.rows(sql`
      with sold as (
        select l.product_id,
               sum(l.base_qty) filter (where s.paid_at >= ${at(half)}) as recent_qty,
               sum(l.base_qty) filter (where s.paid_at < ${at(half)}) as earlier_qty,
               sum(l.base_qty) as qty, sum(l.cost_total) as cost, sum(l.line_total - l.discount) as sales
          from pos.sale_lines l
          join pos.sales s on s.tenant_id = l.tenant_id and s.id = l.sale_id
         where l.tenant_id = ${tenantId} and s.status = 'completed' and s.paid_at >= ${at(PROMO_WINDOW_DAYS)}
         group by l.product_id
      )
      select p.id, p.name, p.sku, p.unit, p.type, p.selling_price, p.cost_price, p.low_stock_threshold,
             c.name as category,
             coalesce(so.qty, 0) as qty, coalesce(so.recent_qty, 0) as recent_qty,
             coalesce(so.earlier_qty, 0) as earlier_qty, coalesce(so.cost, 0) as cost, coalesce(so.sales, 0) as sales,
             (select coalesce(sum(b.qty_remaining), 0) from pos.stock_batches b
               where b.tenant_id = p.tenant_id and b.product_id = p.id) as on_hand,
             exists (select 1 from pos.product_images i
                      where i.tenant_id = p.tenant_id and i.product_id = p.id) as has_photo
        from pos.products p
        left join pos.categories c on c.tenant_id = p.tenant_id and c.id = p.category_id
        left join sold so on so.product_id = p.id
       where p.tenant_id = ${tenantId} and p.deleted_at is null and p.is_active
         and not p.awaiting_price and p.selling_price > 0 and p.type <> 'ingredient'`);
    const candidates = rows.flatMap((r) => {
      const price = n(r.selling_price);
      const qty = n(r.qty);
      const unitCost =
        qty > 0 && n(r.cost) > 0
          ? rupiahAvg(n(r.cost), qty)
          : n(r.cost_price) > 0
            ? n(r.cost_price)
            : null;
      const marginPercent =
        unitCost === null
          ? null
          : oneDecimal(((price - unitCost) * 100) / price);
      const stocked = r.type === 'product';
      const onHand = stocked ? n(r.on_hand) : null;
      if (marginPercent !== null && marginPercent <= 0) return [];
      if (onHand !== null && onHand <= 0) return [];
      const recent = n(r.recent_qty);
      const earlier = n(r.earlier_qty);
      const trend =
        recent > earlier ? 'up' : recent < earlier ? 'down' : 'flat';
      const reasons: string[] = [];
      let score = marginPercent === null ? 15 : Math.min(marginPercent, 80);
      if (marginPercent !== null && marginPercent >= 40)
        reasons.push(`Untung besar: margin ${marginPercent}%.`);
      if (marginPercent === null)
        reasons.push(
          'Harga modal belum diisi, jadi untungnya belum diketahui.',
        );
      if (qty > 0) {
        score += 15;
        reasons.push(
          `Terjual ${qty} ${r.unit as string} dalam ${PROMO_WINDOW_DAYS} hari.`,
        );
      }
      if (trend === 'up') {
        score += 10;
        reasons.push('Penjualannya sedang naik.');
      }
      if (onHand === null || onHand > n(r.low_stock_threshold) * 2) {
        score += 10;
        if (onHand !== null)
          reasons.push(`Stok cukup: ${onHand} ${r.unit as string}.`);
      } else
        reasons.push(
          `Stok tinggal ${onHand} ${r.unit as string}, siapkan dulu sebelum promosi.`,
        );
      if (r.has_photo) score += 5;
      else reasons.push('Belum ada foto produk.');
      return [
        {
          productId: r.id as string,
          name: r.name as string,
          sku: r.sku as string,
          category: (r.category as string | null) ?? null,
          sellingPrice: price,
          unitCost,
          marginPercent,
          soldLast30Days: qty,
          salesLast30Days: n(r.sales),
          trend,
          onHand,
          hasPhoto: !!r.has_photo,
          score: Math.round(score),
          reasons,
        },
      ];
    });
    candidates.sort(
      (a, b) => b.score - a.score || a.name.localeCompare(b.name, 'id'),
    );
    return {
      windowDays: PROMO_WINDOW_DAYS,
      rule: 'Produk rugi, habis, belum berharga, nonaktif atau bahan tidak ikut. Nilai: margin, terjual 30 hari, tren naik, stok cukup, ada foto.',
      total: candidates.length,
      rows: candidates.slice(0, limit),
    };
  }

  /** V3-04: what the business looks like, so the assessment does not ask what the POS already knows. */
  async businessProfile(tenantId: string) {
    const today = storeToday(tenantId);
    const tz = await this.reports.timezone(tenantId);
    const since = (days: number) =>
      sql`((${today} - ${days}::int)::timestamp at time zone ${tz})`;
    const [top, [prices], hours, [month]] = await Promise.all([
      this.rows(sql`
        select p.id, p.name, sum(l.base_qty) as qty, sum(l.line_total - l.discount) as sales
          from pos.sale_lines l
          join pos.sales s on s.tenant_id = l.tenant_id and s.id = l.sale_id
          join pos.products p on p.tenant_id = l.tenant_id and p.id = l.product_id
         where l.tenant_id = ${tenantId} and s.status = 'completed' and s.paid_at >= ${since(90)}
         group by p.id, p.name
         order by sales desc, p.name
         limit 5`),
      this.rows(sql`
        select min(selling_price) as low, max(selling_price) as high,
               percentile_disc(0.5) within group (order by selling_price) as median, count(*) as n
          from pos.products
         where tenant_id = ${tenantId} and deleted_at is null and is_active and not awaiting_price
           and selling_price > 0 and type <> 'ingredient'`),
      this.rows(sql`
        select extract(hour from paid_at at time zone ${tz})::int as h, count(*) as orders
          from pos.sales
         where tenant_id = ${tenantId} and status = 'completed' and paid_at >= ${since(30)}
         group by h
         order by orders desc, h
         limit 3`),
      this.rows(sql`
        select coalesce(sum(total - tax) filter (where paid_at >= ${since(30)}), 0) as revenue,
               count(distinct (paid_at at time zone ${tz})::date) filter (where paid_at >= ${since(30)}) as days,
               to_char(min(paid_at) at time zone ${tz}, 'YYYY-MM-DD') as first_sale
          from pos.sales
         where tenant_id = ${tenantId} and status = 'completed'`),
    ]);
    const band = revenueBand(n(month.revenue));
    return {
      timezone: tz,
      bestSellers90Days: top.map((r) => ({
        productId: r.id as string,
        name: r.name as string,
        qty: n(r.qty),
        sales: n(r.sales),
      })),
      priceRange:
        n(prices.n) > 0
          ? {
              lowest: n(prices.low),
              median: n(prices.median),
              highest: n(prices.high),
              products: n(prices.n),
            }
          : null,
      busiestHours30Days: hours.map((r) => ({
        hour: n(r.h),
        orders: n(r.orders),
      })),
      revenueLast30Days: { band: band.key, label: band.label },
      salesDaysLast30Days: n(month.days),
      firstSaleDate: (month.first_sale as string | null) ?? null,
    };
  }
}
