import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Module,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { validate } from '../common/validation';
import { ExpensesModule } from '../expenses/expenses.controller';
import { PurchasingModule } from '../purchasing/purchasing.controller';
import { ReportsModule } from '../reports/reports.controller';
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
