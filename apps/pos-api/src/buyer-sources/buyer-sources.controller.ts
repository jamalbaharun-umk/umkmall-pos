import {
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  Put,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { validate } from '../common/validation';
import { type Db, InjectDb } from '../db/db.module';
import { BUYER_SOURCES, type BuyerSource, salesSettings } from '../db/schema';
import { dateLabel, int, rp } from '../reports/pdf/format';
import { ReportExportModule } from '../reports/export/export.controller';
import { ReportPdfService } from '../reports/export/report-pdf.service';
import { ReportsModule } from '../reports/reports.controller';
import { DateRange } from '../reports/reports.schemas';
import { ReportsService } from '../reports/reports.service';
import type { BarsVisual } from '../reports/visuals/types';
import { RequirePermission } from '../staff/require-permission';
import { CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';

/** The pay screen's words for each source (design 68), shared by the report, its PDF and the screen. */
export const BUYER_SOURCE_LABELS: Record<BuyerSource | 'unset', string> = {
  walk_in: 'Lewat toko',
  instagram: 'Instagram',
  whatsapp: 'WhatsApp',
  tiktok: 'TikTok',
  marketplace: 'Marketplace',
  other: 'Lainnya',
  unset: 'Tidak diisi',
};

const Toggle = z.object({ enabled: z.boolean() }).strict();

type Row = { source: string | null; sales: unknown; revenue: unknown };

/**
 * V3-08 (design 68): "Catat asal pembeli" and the report "Omzet per asal pembeli". Completed sales only, dated by
 * `paid_at` (a voided sale leaves its source's figures), revenue without tax like every other report.
 */
@Injectable()
export class BuyerSourcesService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly reports: ReportsService,
  ) {}

  async setEnabled(tenantId: string, enabled: boolean) {
    await this.db
      .insert(salesSettings)
      .values({ tenantId, buyerSourceEnabled: enabled })
      .onConflictDoUpdate({
        target: salesSettings.tenantId,
        set: { buyerSourceEnabled: enabled },
      });
    return { enabled };
  }

  async report(tenantId: string, range: DateRange) {
    const tz = await this.reports.timezone(tenantId);
    const { start, end } = this.reports.bounds(range, tz);
    const rows = [
      ...(await this.db.execute(sql`
        select s.buyer_source as source, count(*) as sales, coalesce(sum(s.total - s.tax), 0) as revenue
          from pos.sales s
         where s.tenant_id = ${tenantId} and s.status = 'completed'
           and s.paid_at >= ${start} and s.paid_at < ${end}
         group by s.buyer_source`)),
    ] as Row[];
    const found = new Map(
      rows.map((r) => [
        r.source ?? 'unset',
        { sales: Number(r.sales), revenue: Number(r.revenue) },
      ]),
    );
    const of = (key: BuyerSource | 'unset') => ({
      source: key,
      label: BUYER_SOURCE_LABELS[key],
      ...(found.get(key) ?? { sales: 0, revenue: 0 }),
    });
    // Most revenue first; "Tidak diisi" always last, so the chosen sources lead.
    const sources = BUYER_SOURCES.map(of).sort(
      (a, b) => b.revenue - a.revenue || b.sales - a.sales,
    );
    const unset = of('unset');
    const all = [...sources, unset];
    return {
      from: range.from,
      to: range.to,
      totals: {
        sales: all.reduce((t, r) => t + r.sales, 0),
        revenue: all.reduce((t, r) => t + r.revenue, 0),
        withSource: sources.reduce((t, r) => t + r.sales, 0),
      },
      rows: all,
    };
  }

  /** The bars of the screen and the PDF: revenue per source, "Tidak diisi" in grey. */
  static visual(r: Awaited<ReturnType<BuyerSourcesService['report']>>) {
    const v: BarsVisual = {
      kind: 'bars',
      id: 'asal-pembeli',
      title: 'Omzet tanpa pajak per asal pembeli',
      unit: 'rupiah',
      categoryLabel: 'Asal pembeli',
      orientation: 'horizontal',
      categories: r.rows.map((x) => x.label),
      // Two stacked series so "Tidak diisi" draws grey and the chosen sources blue.
      stacked: true,
      series: [
        {
          label: 'Omzet tanpa pajak',
          color: 1,
          values: r.rows.map((x) => (x.source === 'unset' ? 0 : x.revenue)),
        },
        {
          label: BUYER_SOURCE_LABELS.unset,
          color: 4,
          values: r.rows.map((x) => (x.source === 'unset' ? x.revenue : 0)),
        },
      ],
    };
    return v;
  }
}

@Controller('buyer-sources')
export class BuyerSourcesController {
  constructor(
    private readonly service: BuyerSourcesService,
    private readonly pdf: ReportPdfService,
  ) {}

  /** The store setting, same permission as the other store settings (tax, timezone). */
  @Put('setting')
  @RequirePermission('catalog.manage')
  setting(@CurrentSession() s: PosSession, @Body() body: unknown) {
    return this.service.setEnabled(s.tenantId, validate(Toggle, body).enabled);
  }

  @Get('report')
  @RequirePermission('reports.view')
  report(@CurrentSession() s: PosSession, @Query() q: unknown) {
    return this.service.report(s.tenantId, validate(DateRange, q));
  }

  @Get('report/pdf')
  @RequirePermission('reports.view')
  async reportPdf(
    @CurrentSession() s: PosSession,
    @Query() q: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const range = validate(DateRange, q);
    const r = await this.service.report(s.tenantId, range);
    const file = await this.pdf.custom(s, {
      title: 'Omzet per asal pembeli',
      period:
        range.from === range.to
          ? dateLabel(range.from)
          : `${dateLabel(range.from)} sampai ${dateLabel(range.to)}`,
      filename: `omzet-asal-pembeli-${range.from}-${range.to}.pdf`,
      build: (b) => {
        b.summary([
          { label: 'Penjualan', value: int(r.totals.sales) },
          {
            label: 'Omzet tanpa pajak',
            value: rp(r.totals.revenue),
            strong: true,
          },
        ]);
        b.chart(BuyerSourcesService.visual(r));
        b.table({
          title: 'Per asal pembeli',
          columns: [
            { label: 'Asal pembeli', weight: 3 },
            { label: 'Penjualan', weight: 1.4, align: 'right' },
            { label: 'Omzet tanpa pajak', weight: 2, align: 'right' },
          ],
          rows: r.rows.map((x) => [x.label, int(x.sales), rp(x.revenue)]),
        });
        b.note(
          'Tidak diisi: penjualan tanpa pilihan asal. Hanya penjualan selesai; struk yang dibatalkan tidak dihitung.',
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
  imports: [ReportsModule, ReportExportModule],
  controllers: [BuyerSourcesController],
  providers: [BuyerSourcesService],
})
export class BuyerSourcesModule {}
