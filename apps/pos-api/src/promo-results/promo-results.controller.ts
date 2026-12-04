import {
  Controller,
  Get,
  Injectable,
  Module,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { storeToday } from '../common/store-day';
import { fieldError, validate } from '../common/validation';
import { type Db, InjectDb } from '../db/db.module';
import { InsightsModule } from '../insights/insights.controller';
import { InsightsService } from '../insights/insights.service';
import { ReportExportModule } from '../reports/export/export.controller';
import { ReportPdfService } from '../reports/export/report-pdf.service';
import { dateLabel, int, rp } from '../reports/pdf/format';
import { DateRange, MAX_SPAN_DAYS } from '../reports/reports.schemas';
import type { BarsVisual } from '../reports/visuals/types';
import { RequirePermission } from '../staff/require-permission';
import { CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';

const DAY_MS = 86_400_000;
/** Most promotions this list shows: the newest first. */
export const MAX_PROMOS = 200;

/** `previous`: the days right before the promotion; `week`: the same weekdays whole weeks earlier. */
export const COMPARE_SHIFTS = ['previous', 'week'] as const;
export type CompareShift = (typeof COMPARE_SHIFTS)[number];

export const PromoResultInput = z
  .object({
    from: z.unknown(),
    to: z.unknown(),
    shift: z
      .enum(COMPARE_SHIFTS, {
        errorMap: () => ({ message: 'Pembanding tidak dikenal' }),
      })
      .default('previous'),
  })
  .transform((q, ctx) => {
    // Each date alone (a voucher may run for years): the span is judged after the window is cut at today (g69-01).
    const from = DateRange.safeParse({ from: q.from, to: q.from });
    const to = DateRange.safeParse({ from: q.to, to: q.to });
    if (!from.success || !to.success) {
      for (const r of [from, to])
        if (!r.success) for (const i of r.error.issues) ctx.addIssue(i);
      return z.NEVER;
    }
    if (from.data.from > to.data.from) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Tanggal akhir tidak boleh sebelum tanggal mulai',
        path: ['to'],
      });
      return z.NEVER;
    }
    return { from: from.data.from, to: to.data.from, shift: q.shift };
  });
export type PromoResultQuery = z.output<typeof PromoResultInput>;

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
const dayCount = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;
const pct = (before: number, after: number) =>
  before > 0 ? Math.round(((after - before) * 1000) / before) / 10 : null;

/**
 * The comparison window for a promotion of `from..end` (end already cut at today): as long as the promotion, either
 * right before it or on the same weekdays whole weeks earlier, so it never overlaps the promotion.
 */
export function beforeWindow(from: string, end: string, shift: CompareShift) {
  const days = dayCount(from, end);
  const back = shift === 'week' ? Math.ceil(days / 7) * 7 : days;
  return { from: addDays(from, -back), to: addDays(end, -back), days };
}

type Row = Record<string, unknown>;

/**
 * V3-09 (design 69) "Hasil promosi": the store's figures while a promotion ran against a window of the same length
 * before it, and the vouchers used meanwhile. Every figure is `goal_outcome`'s and `voucher_report`'s (completed sales,
 * by paid date, revenue without tax), so the screen, its PDF and the agent's tools say the same numbers.
 */
@Injectable()
export class PromoResultsService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly insights: InsightsService,
  ) {}

  private async today(tenantId: string) {
    const [r] = [
      ...(await this.db.execute(
        sql`select ${storeToday(tenantId)}::text as today`,
      )),
    ] as Row[];
    return r.today as string;
  }

  /** The promotions to pick from: the store's live vouchers, running first, then the latest to end. */
  async promos(tenantId: string) {
    const today = await this.today(tenantId);
    const rows = [
      ...(await this.db.execute(sql`
        select v.id, v.code, v.name, v.start_date::text as start_date, v.expired::text as expired
          from pos.vouchers v
         where v.tenant_id = ${tenantId} and v.deleted_at is null
         order by (v.start_date <= ${today}::date and v.expired >= ${today}::date) desc,
                  (v.start_date > ${today}::date), v.expired desc, v.code
         limit ${MAX_PROMOS}`)),
    ] as Row[];
    return {
      today,
      promos: rows.map((r) => {
        const startDate = r.start_date as string;
        const expired = r.expired as string;
        return {
          id: r.id as string,
          code: r.code as string,
          name: r.name as string,
          startDate,
          expired,
          status:
            startDate > today
              ? ('upcoming' as const)
              : expired < today
                ? ('ended' as const)
                : ('running' as const),
        };
      }),
    };
  }

  async result(tenantId: string, q: PromoResultQuery) {
    const today = await this.today(tenantId);
    if (q.from > today)
      throw fieldError(
        'from',
        'Promosi belum mulai. Hasilnya bisa dilihat mulai tanggal mulainya.',
      );
    const running = q.to >= today;
    const end = running ? today : q.to;
    if (dayCount(q.from, end) > MAX_SPAN_DAYS)
      throw fieldError(
        'to',
        `Rentang tanggal paling lama ${MAX_SPAN_DAYS} hari sampai hari ini`,
      );
    const before = beforeWindow(q.from, end, q.shift);
    const [outcome, vouchers] = await Promise.all([
      this.insights.goalOutcome(tenantId, {
        beforeFrom: before.from,
        beforeTo: before.to,
        afterFrom: q.from,
        afterTo: end,
        productIds: undefined,
        categoryId: undefined,
        voucherCode: undefined,
      }),
      this.insights.voucherReport(tenantId, { from: q.from, to: end }),
    ]);
    const figures = (w: typeof outcome.before) => ({
      from: w.from,
      to: w.to,
      revenue: w.revenue,
      orders: w.orders,
      averageOrder: w.averageOrder,
      newCustomers: w.newCustomers,
      returningCustomers: w.returningCustomers,
      ordersWithoutCustomer: w.ordersWithoutCustomer,
    });
    const b = figures(outcome.before);
    const d = figures(outcome.after);
    const used = vouchers.vouchers.filter((v) => v.uses > 0);
    return {
      today,
      shift: q.shift,
      days: before.days,
      requestedTo: q.to,
      running,
      // "Belum ada pembanding": nothing was sold in the window before, so no percent is worked out.
      comparable: b.orders > 0,
      before: b,
      during: d,
      change: {
        revenue: d.revenue - b.revenue,
        revenuePct: pct(b.revenue, d.revenue),
        ordersPct: pct(b.orders, d.orders),
        averageOrderPct: pct(b.averageOrder, d.averageOrder),
      },
      discountGiven: vouchers.totals.discountGiven,
      vouchers: used.map((v) => ({
        code: v.code,
        name: v.name,
        uses: v.uses,
        kuotaLeft: v.kuotaLeft,
        // V3f-04: a voucher deleted since it was used has no quota left to speak of; the screen says "dihapus".
        deleted: v.deleted,
        discountGiven: v.discountGiven,
      })),
    };
  }

  /** Revenue before and during, from zero: grey-blue before, blue during (design 69). */
  static visual(r: Awaited<ReturnType<PromoResultsService['result']>>) {
    const v: BarsVisual = {
      kind: 'bars',
      id: 'hasil-promosi',
      title: 'Omzet tanpa pajak',
      unit: 'rupiah',
      categoryLabel: 'Periode',
      orientation: 'horizontal',
      categories: ['Sebelum promo', 'Selama promo'],
      stacked: true,
      series: [
        {
          label: 'Sebelum promo',
          color: 4,
          values: [r.before.revenue, 0],
        },
        { label: 'Selama promo', color: 1, values: [0, r.during.revenue] },
      ],
    };
    return v;
  }
}

const range = (from: string, to: string) =>
  from === to ? dateLabel(from) : `${dateLabel(from)} sampai ${dateLabel(to)}`;

/** The PDF's optional promotion: its own start date tells whether the window was cut to the last 366 days (g69-21). */
const PdfPromo = z.object({
  promo: z
    .string()
    .uuid({ message: 'Promosi tidak dikenal' })
    .optional()
    .catch(undefined),
});

@Controller('promo-results')
@RequirePermission('reports.view')
export class PromoResultsController {
  constructor(
    private readonly service: PromoResultsService,
    private readonly pdf: ReportPdfService,
  ) {}

  @Get('promos')
  promos(@CurrentSession() s: PosSession) {
    return this.service.promos(s.tenantId);
  }

  @Get()
  result(@CurrentSession() s: PosSession, @Query() q: unknown) {
    return this.service.result(s.tenantId, validate(PromoResultInput, q));
  }

  @Get('pdf')
  async resultPdf(
    @CurrentSession() s: PosSession,
    @Query() q: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const query = validate(PromoResultInput, q);
    const r = await this.service.result(s.tenantId, query);
    const promoId = PdfPromo.parse(q ?? {}).promo;
    const promo = promoId
      ? (await this.service.promos(s.tenantId)).promos.find(
          (p) => p.id === promoId,
        )
      : undefined;
    const cut = !!promo && promo.startDate < r.during.from;
    const file = await this.pdf.custom(s, {
      title: 'Hasil promosi',
      period: `Selama promo ${range(r.during.from, r.during.to)}${r.running ? ' (berjalan)' : ''}, sebelum promo ${range(r.before.from, r.before.to)}`,
      filename: `hasil-promosi-${r.during.from}-${r.during.to}.pdf`,
      build: (b) => {
        // g69-06, g69-21: the PDF says what the screen says. Nothing sold before: no "naik", only what the promotion
        // took, and the empty days are named.
        const d = r.change.revenue;
        b.summary([
          r.comparable
            ? {
                label:
                  d === 0 ? 'Omzet sama' : d > 0 ? 'Omzet naik' : 'Omzet turun',
                value: rp(Math.abs(d)),
                strong: true,
              }
            : {
                label: 'Omzet selama promo',
                value: rp(r.during.revenue),
                strong: true,
              },
          { label: 'Diskon voucher diberikan', value: rp(r.discountGiven) },
        ]);
        if (!r.comparable)
          b.note(
            `Tidak ada penjualan ${range(r.before.from, r.before.to)}, jadi persen tidak dihitung.`,
          );
        if (r.running)
          b.note(`Pembanding dipotong sama panjang: ${r.days} hari.`);
        if (cut)
          b.note(
            `Promosi ini lebih dari ${MAX_SPAN_DAYS} hari, jadi yang dihitung hanya ${MAX_SPAN_DAYS} hari terakhir.`,
          );
        b.chart(PromoResultsService.visual(r));
        const pctText = (x: number | null) =>
          x === null
            ? 'Belum ada pembanding'
            : `${x > 0 ? '+' : ''}${x.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`;
        b.table({
          title: 'Sebelum dan selama promo',
          columns: [
            { label: 'Angka', weight: 3 },
            { label: 'Sebelum promo', weight: 2, align: 'right' },
            { label: 'Selama promo', weight: 2, align: 'right' },
            { label: 'Perubahan', weight: 2, align: 'right' },
          ],
          rows: [
            [
              'Omzet tanpa pajak',
              rp(r.before.revenue),
              rp(r.during.revenue),
              pctText(r.change.revenuePct),
            ],
            [
              'Pesanan',
              int(r.before.orders),
              int(r.during.orders),
              pctText(r.change.ordersPct),
            ],
            [
              'Rata-rata belanja',
              rp(r.before.averageOrder),
              rp(r.during.averageOrder),
              pctText(r.change.averageOrderPct),
            ],
            [
              'Pelanggan baru (orang)',
              int(r.before.newCustomers),
              int(r.during.newCustomers),
              '',
            ],
            [
              'Pelanggan kembali (orang)',
              int(r.before.returningCustomers),
              int(r.during.returningCustomers),
              '',
            ],
            [
              'Pesanan tanpa nama pelanggan',
              int(r.before.ordersWithoutCustomer),
              int(r.during.ordersWithoutCustomer),
              '',
            ],
          ],
        });
        if (r.vouchers.length)
          b.table({
            title: 'Voucher dipakai selama promo',
            columns: [
              { label: 'Kode', weight: 2 },
              { label: 'Dipakai', weight: 1.4, align: 'right' },
              { label: 'Sisa kuota', weight: 1.4, align: 'right' },
              { label: 'Diskon diberikan', weight: 2, align: 'right' },
            ],
            rows: r.vouchers.map((v) => [
              v.code,
              int(v.uses),
              v.deleted ? 'Dihapus' : int(v.kuotaLeft),
              rp(v.discountGiven),
            ]),
          });
        b.note(
          'Hari ramai, libur, atau gajian bisa ikut memengaruhi. Angka hanya dari penjualan selesai di POS, menurut tanggal bayar, omzet tanpa pajak; struk yang dibatalkan tidak dihitung. Pelanggan dihitung dalam orang; pesanan tanpa nama pelanggan (kasir tidak memilih pelanggan saat bayar) tidak masuk hitungan pelanggan.',
        );
      },
    });
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${file.filename}"`,
      'Cache-Control': 'no-store',
    });
    return new StreamableFile(file.bytes);
  }
}

@Module({
  imports: [InsightsModule, ReportExportModule],
  controllers: [PromoResultsController],
  providers: [PromoResultsService],
})
export class PromoResultsModule {}
