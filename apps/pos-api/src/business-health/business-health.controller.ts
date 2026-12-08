import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Module,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { validate } from '../common/validation';
import { ExpensesModule } from '../expenses/expenses.controller';
import { PurchasingModule } from '../purchasing/purchasing.controller';
import { ReportsModule } from '../reports/reports.controller';
import { ReportPageQuery } from '../reports/report-page';
import { toCsv } from '../reports/csv';
import { RequirePermission } from '../staff/require-permission';
import { AgentRoute, CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import {
  BusinessHealthService,
  type HealthPeriod,
} from './business-health.service';

export const HealthQuery = z.object({
  months: z
    .enum(['6', '12', 'all'])
    .default('12')
    .transform((m): HealthPeriod => (m === 'all' ? 'all' : m === '6' ? 6 : 12)),
});

export const ClosedDaysInput = z.object({
  closedWeekdays: z
    .array(z.number().int().min(1).max(7))
    .max(7)
    .refine((d) => new Set(d).size < 7, 'Toko harus buka minimal satu hari'),
});

/** "Kesehatan usaha": a margin figure like profit and loss, so `reports.view` (Pemilik and Admin by default). */
@Controller('reports/business-health')
@RequirePermission('reports.view')
export class BusinessHealthController {
  constructor(private readonly health: BusinessHealthService) {}

  @AgentRoute()
  @Get()
  report(@CurrentSession() s: PosSession, @Query() q: unknown) {
    return this.health.report(s.tenantId, validate(HealthQuery, q).months);
  }

  /**
   * The store's regular closed days (design 72 r2: the owner alone changes them). A change recounts every month
   * shown; no history of the old setting is kept, and one-off closures (Lebaran) are not supported yet.
   */
  @Put('closed-days')
  closedDays(@CurrentSession() s: PosSession, @Body() body: unknown) {
    if (s.kind !== 'owner') throw new ForbiddenException();
    return this.health.setClosedWeekdays(
      s.tenantId,
      validate(ClosedDaysInput, body).closedWeekdays,
    );
  }

  /** The page's product table, one page at a time (design 71). */
  @Get('products')
  products(@CurrentSession() s: PosSession, @Query() q: unknown) {
    const page = validate(ReportPageQuery, q);
    return this.health.products(s.tenantId, validate(HealthQuery, q).months, {
      ...page,
      page: page.page ?? 1,
    });
  }

  /**
   * CSV (owner and admin, design 72): one row per month in the period, then each status with its value. Same
   * figures as the screen; no customer name.
   */
  @Get('csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="kesehatan-usaha.csv"')
  async csv(@CurrentSession() s: PosSession, @Query() q: unknown) {
    const r = await this.health.report(
      s.tenantId,
      validate(HealthQuery, q).months,
    );
    const pct = (bps: number | null) =>
      bps == null ? null : `${Math.round(bps / 10) / 10}%`;
    const months = r.monthly.map((m) => [
      m.month,
      m.revenue,
      m.cost,
      m.grossProfit,
      m.shrinkage,
      m.expenses,
      m.netProfit,
      pct(m.marginBps),
      m.recordingDays,
      m.openDays,
      m.partial ? 'Bulan berjalan' : null,
    ]);
    const metrics = r.metrics.map((m) => [
      m.label,
      m.statusLabel,
      pct(m.valueBps),
      m.basis === 'official' ? 'Aturan resmi' : 'Aturan POS',
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
    return toCsv(
      [
        'Bulan',
        'Hasil jualan',
        'Harga modal',
        'Untung dari jualan',
        'Susut stok',
        'Biaya toko',
        'Untung setelah biaya toko',
        'Untung per Rp100 jualan',
        'Hari ada jualan',
        'Hari buka',
        'Catatan',
      ],
      [
        ...months,
        [],
        ['Ukuran', 'Status', 'Nilai', 'Acuan'],
        ...metrics,
        [],
        ['Versi definisi', r.definitionsVersion],
      ],
    );
  }

  @Get('summary')
  summary(@CurrentSession() s: PosSession) {
    return this.health.summary(s.tenantId);
  }
}

@Module({
  imports: [ReportsModule, ExpensesModule, PurchasingModule],
  controllers: [BusinessHealthController],
  providers: [BusinessHealthService],
  exports: [BusinessHealthService],
})
export class BusinessHealthModule {}
