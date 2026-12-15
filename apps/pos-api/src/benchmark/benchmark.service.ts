import {
  ConflictException,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { recordAudit } from '../audit/record';
import { storeToday } from '../common/store-day';
import { loadEnv } from '../config';
import { type Db, InjectDb } from '../db/db.module';
import { FINAL_SALE_STATUSES } from '../db/schema';
import { ReportsService } from '../reports/reports.service';
import type { PosSession } from '../tenancy/session';
import {
  BENCHMARK_MIN_STORES,
  median,
  METRICS,
  type Metric,
  mode,
  normaliseRegion,
  peakWindow,
  periods,
  roundedPosition,
  RECORDED_DAYS,
  SNAPSHOT_MAX_AGE_HOURS,
} from './rules';

type Row = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0);
const orNull = (v: unknown) => (v === null || v === undefined ? null : n(v));
const FINAL = sql.join(
  FINAL_SALE_STATUSES.map((st) => sql`${st}`),
  sql`, `,
);

const Region = z.string().trim().min(2).max(60);
export const JoinInput = z
  .object({ province: Region, city: Region, district: Region })
  .strict();

const LEVELS = ['district', 'city', 'province'] as const;
type Level = (typeof LEVELS)[number];
type Member = { province: string; city: string; district: string };

const COLUMN: Record<Metric, string> = {
  growthPct: 'growth_pct',
  marginPct: 'margin_pct',
  basket: 'basket',
  stockDays: 'stock_days',
  qrisPct: 'qris_pct',
};

/**
 * G3a "Bandingkan tokoku" (plan 2026-12-15-003, design 85). A store that joins gives its own ratios (computed by
 * the nightly job) and sees, for its business type, where it sits among at least BENCHMARK_MIN_STORES stores of its
 * district, else its city, else its province. Only counts, medians and the store's own values leave this service:
 * never another store's row, never a rupiah total of another store.
 */
@Injectable()
export class BenchmarkService implements OnModuleInit, OnModuleDestroy {
  private readonly env = loadEnv();
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectDb() private readonly db: Db,
    private readonly reports: ReportsService,
  ) {}

  onModuleInit() {
    const every = this.env.POS_BENCHMARK_INTERVAL_SECONDS;
    if (every > 0) {
      this.timer = setInterval(
        () => void this.refreshDue().catch(() => undefined),
        every * 1000,
      );
      this.timer.unref();
    }
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async rows(q: ReturnType<typeof sql>): Promise<Row[]> {
    return [...(await this.db.execute(q))] as Row[];
  }

  private async member(tenantId: string): Promise<Member | null> {
    const [m] = await this.rows(sql`
      select province, city, district from pos.benchmark_members where tenant_id = ${tenantId}`);
    return (m as Member | undefined) ?? null;
  }

  private async businessType(tenantId: string): Promise<string | null> {
    const [p] = await this.rows(sql`
      select business_type from pos.store_profiles where tenant_id = ${tenantId}`);
    return (p?.business_type as string | undefined) ?? null;
  }

  /** Days since the store's first completed sale (0 without one). */
  private async recordedDays(tenantId: string): Promise<number> {
    const [r] = await this.rows(sql`
      select coalesce(${storeToday(tenantId)} - min((s.paid_at at time zone coalesce(
               (select timezone from pos.report_settings where tenant_id = ${tenantId}), 'Asia/Jakarta'))::date), 0) as days
        from pos.sales s
       where s.tenant_id = ${tenantId} and s.status in (${FINAL})`);
    return n(r?.days);
  }

  /**
   * How many OTHER comparing stores of this type each level of a region holds (the asking store left out). One owner
   * account holds one store (`tenants.user_id` is unique), so stores and owners count the same.
   */
  private async cellCounts(type: string, region: Member, tenantId: string) {
    const [r] = await this.rows(sql`
      select count(*) filter (where m.province = ${region.province} and m.city = ${region.city}
                                and m.district = ${region.district})::int as district,
             count(*) filter (where m.province = ${region.province} and m.city = ${region.city})::int as city,
             count(*) filter (where m.province = ${region.province})::int as province
        from pos.benchmark_snapshots s
        join pos.benchmark_members m on m.tenant_id = s.tenant_id
       where s.business_type = ${type} and s.tenant_id <> ${tenantId}`);
    return {
      district: n(r.district),
      city: n(r.city),
      province: n(r.province),
    };
  }

  private where(level: Level, region: Member) {
    if (level === 'district')
      return sql`m.province = ${region.province} and m.city = ${region.city} and m.district = ${region.district}`;
    if (level === 'city')
      return sql`m.province = ${region.province} and m.city = ${region.city}`;
    return sql`m.province = ${region.province}`;
  }

  /** Before joining: how many stores of the same kind already compare there (only when there are enough). */
  async peers(tenantId: string, raw: z.infer<typeof JoinInput>) {
    const type = await this.businessType(tenantId);
    if (!type) return { businessType: null, level: null, count: null };
    const region = this.regionOf(raw);
    const counts = await this.cellCounts(type, region, tenantId);
    const level = LEVELS.find((l) => counts[l] >= BENCHMARK_MIN_STORES);
    return {
      businessType: type,
      level: level ?? null,
      count: level ? counts[level] : null,
    };
  }

  private regionOf(raw: z.infer<typeof JoinInput>): Member {
    return {
      province: normaliseRegion(raw.province, 'province'),
      city: normaliseRegion(raw.city, 'city'),
      district: normaliseRegion(raw.district, 'district'),
    };
  }

  async status(s: PosSession) {
    const tenantId = s.tenantId;
    const [member, type] = await Promise.all([
      this.member(tenantId),
      this.businessType(tenantId),
    ]);
    if (!member)
      return { state: 'off' as const, businessType: type, region: null };
    const base = { businessType: type, region: member };
    const days = await this.recordedDays(tenantId);
    if (days < RECORDED_DAYS)
      return {
        ...base,
        state: 'young' as const,
        daysLeft: RECORDED_DAYS - days,
      };
    const snapshot = () =>
      this.rows(
        sql`select * from pos.benchmark_snapshots where tenant_id = ${tenantId}`,
      );
    let [own] = await snapshot();
    // The owner changed the business type in Profil toko: compare with the new kind now, not after the night's run.
    if (own && type && own.business_type !== type) {
      await this.refresh(tenantId);
      [own] = await snapshot();
    }
    if (!own || !type) return { ...base, state: 'waiting' as const };
    const counts = await this.cellCounts(type, member, tenantId);
    // At least BENCHMARK_MIN_STORES other stores, so one store joining or leaving moves the figures little.
    const level = LEVELS.find((l) => counts[l] >= BENCHMARK_MIN_STORES);
    if (!level)
      return {
        ...base,
        state: 'thin' as const,
        monthTo: own.month_to as string,
      };
    const others = await this.rows(sql`
      select s.* from pos.benchmark_snapshots s
        join pos.benchmark_members m on m.tenant_id = s.tenant_id
       where s.business_type = ${own.business_type as string} and ${this.where(level, member)}
         and s.tenant_id <> ${tenantId}`);
    const metrics = METRICS.map((key) => {
      const mine = orNull(own[COLUMN[key]]);
      const values = others
        .map((o) => orNull(o[COLUMN[key]]))
        .filter((v): v is number => v !== null);
      if (mine === null || values.length < BENCHMARK_MIN_STORES)
        return {
          key,
          mine,
          median: null,
          peers: values.length,
          below: null,
          above: null,
          place: null,
        };
      const p = roundedPosition(mine, values);
      return {
        key,
        mine,
        // A median in rupiah of other stores' baskets is not shown: ratios only (design 85).
        median: key === 'basket' ? null : median([...values, mine]),
        peers: values.length,
        ...p,
      };
    });
    const peaks = others
      .map((o) => orNull(o.peak_hour))
      .filter((v): v is number => v !== null);
    return {
      ...base,
      state: 'ready' as const,
      level,
      stores: counts[level] + 1,
      monthTo: own.month_to as string,
      metrics,
      peak: {
        mine: orNull(own.peak_hour),
        nearby: peaks.length >= BENCHMARK_MIN_STORES ? mode(peaks) : null,
      },
    };
  }

  async join(s: PosSession, raw: z.infer<typeof JoinInput>) {
    const type = await this.businessType(s.tenantId);
    if (!type)
      throw new ConflictException({
        code: 'profile_missing',
        message: 'Isi dulu jenis usaha di Profil toko.',
      });
    const region = this.regionOf(raw);
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`
        insert into pos.benchmark_members (tenant_id, province, city, district, joined_by)
        values (${s.tenantId}, ${region.province}, ${region.city}, ${region.district}, ${s.actorId})
        on conflict (tenant_id) do update
          set province = excluded.province, city = excluded.city, district = excluded.district`);
      await recordAudit(tx, s, 'benchmark_join', {});
    });
    return { ok: true };
  }

  /** "Berhenti ikut": the consent and the store's figures go at once. */
  async leave(s: PosSession) {
    await this.db.transaction(async (tx) => {
      await tx.execute(
        sql`delete from pos.benchmark_snapshots where tenant_id = ${s.tenantId}`,
      );
      const gone = [
        ...(await tx.execute(
          sql`delete from pos.benchmark_members where tenant_id = ${s.tenantId} returning tenant_id`,
        )),
      ];
      if (gone.length > 0) await recordAudit(tx, s, 'benchmark_leave', {});
    });
    return { ok: true };
  }

  /** Recomputes one member's ratios (or drops them while the store is too young or has no business type). */
  async refresh(tenantId: string): Promise<boolean> {
    await this.db.execute(
      sql`update pos.benchmark_members set checked_at = now() where tenant_id = ${tenantId}`,
    );
    const [member, type, days] = await Promise.all([
      this.member(tenantId),
      this.businessType(tenantId),
      this.recordedDays(tenantId),
    ]);
    if (!member || !type || days < RECORDED_DAYS) {
      await this.db.execute(
        sql`delete from pos.benchmark_snapshots where tenant_id = ${tenantId}`,
      );
      return false;
    }
    const tz = await this.reports.timezone(tenantId);
    const [t] = await this.rows(
      sql`select ${storeToday(tenantId)}::text as today`,
    );
    const p = periods(t.today as string);
    const [cur, prev] = await Promise.all([
      this.reports.salesTotals(tenantId, tz, p.current),
      this.reports.salesTotals(tenantId, tz, p.previous),
    ]);
    const revenue = cur.revenue - cur.tax;
    const prevRevenue = prev.revenue - prev.tax;
    const { start, end } = this.reports.bounds(p.current, tz);
    const [extra] = await this.rows(sql`
      select
        (select coalesce(sum(b.qty_remaining * b.unit_cost), 0) from pos.stock_batches b
           join pos.products pr on pr.tenant_id = b.tenant_id and pr.id = b.product_id
          where b.tenant_id = ${tenantId} and pr.deleted_at is null and b.qty_remaining > 0) as stock_value,
        count(*) filter (where pm.is_wallet or (pm.is_online and pm.gateway_method like '%qris'))::int as qris,
        count(*)::int as paid,
        array(select count(x.id)::int from generate_series(0, 23) h
                left join pos.sales x on x.tenant_id = ${tenantId} and x.status in (${FINAL})
                 and x.paid_at >= ${start} and x.paid_at < ${end}
                 and extract(hour from x.paid_at at time zone ${tz}) = h
               group by h order by h) as per_hour
        from pos.sales s
        join pos.payment_methods pm on pm.tenant_id = s.tenant_id and pm.id = s.payment_method_id
       where s.tenant_id = ${tenantId} and s.status in (${FINAL})
         and s.paid_at >= ${start} and s.paid_at < ${end}`);
    const spanDays =
      (Date.parse(p.current.to) - Date.parse(p.current.from)) / 86_400_000 + 1;
    const dailyCost = cur.cost / spanDays;
    const snapshot = {
      growthPct:
        prevRevenue > 0
          ? Math.round(((revenue - prevRevenue) * 100) / prevRevenue)
          : null,
      marginPct:
        revenue > 0 ? Math.floor((cur.grossProfit * 100) / revenue) : null,
      basket: cur.salesCount > 0 ? Math.round(revenue / cur.salesCount) : null,
      stockDays:
        dailyCost > 0 ? Math.round(n(extra.stock_value) / dailyCost) : null,
      qrisPct:
        n(extra.paid) > 0
          ? Math.round((n(extra.qris) * 100) / n(extra.paid))
          : null,
      peakHour: peakWindow((extra.per_hour as number[]).map(Number)),
    };
    await this.db.execute(sql`
      insert into pos.benchmark_snapshots
        (tenant_id, business_type, computed_at, month_to, growth_pct, margin_pct, basket, stock_days, qris_pct, peak_hour)
      values (${tenantId}, ${type}, now(), ${p.monthTo}, ${snapshot.growthPct}, ${snapshot.marginPct},
              ${snapshot.basket}, ${snapshot.stockDays}, ${snapshot.qrisPct}, ${snapshot.peakHour})
      on conflict (tenant_id) do update set
        business_type = excluded.business_type, computed_at = excluded.computed_at, month_to = excluded.month_to,
        growth_pct = excluded.growth_pct, margin_pct = excluded.margin_pct, basket = excluded.basket,
        stock_days = excluded.stock_days, qris_pct = excluded.qris_pct, peak_hour = excluded.peak_hour`);
    return true;
  }

  /** The job: members not looked at for SNAPSHOT_MAX_AGE_HOURS, 50 at a time. */
  async refreshDue(): Promise<number> {
    const due = await this.rows(sql`
      select m.tenant_id from pos.benchmark_members m
       where m.checked_at is null or m.checked_at < now() - make_interval(hours => ${SNAPSHOT_MAX_AGE_HOURS})
       order by m.checked_at nulls first limit 50`);
    let done = 0;
    for (const r of due) {
      if (await this.refresh(r.tenant_id as string).catch(() => false))
        done += 1;
    }
    return done;
  }
}
