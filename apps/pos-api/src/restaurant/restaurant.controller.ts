import { Body, Controller, Get, Module, Put, Query } from '@nestjs/common';
import { validate } from '../common/validation';
import { ReportsModule } from '../reports/reports.controller';
import { DateRange } from '../reports/reports.schemas';
import { RequirePermission } from '../staff/require-permission';
import { CurrentSession, HelperRoute } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import { offeredOrderTypes, RestaurantSettingsInput } from './restaurant';
import { RestaurantService } from './restaurant.service';

/** UMK-2385 (designs 74, 76): Pengaturan > Mode restoran, and the sales report per order type. */
@Controller('restaurant')
export class RestaurantController {
  constructor(private readonly service: RestaurantService) {}

  /** Every till reads it: which features show, which order types it offers and starts on. */
  @HelperRoute()
  @Get('settings')
  async settings(@CurrentSession() s: PosSession) {
    const r = await this.service.get(s.tenantId);
    return { ...r, offeredOrderTypes: offeredOrderTypes(r) };
  }

  @Put('settings')
  async update(@CurrentSession() s: PosSession, @Body() body: unknown) {
    const r = await this.service.update(
      s,
      validate(RestaurantSettingsInput, body),
    );
    return { ...r, offeredOrderTypes: offeredOrderTypes(r) };
  }

  @Get('order-types/report')
  @RequirePermission('reports.view')
  report(@CurrentSession() s: PosSession, @Query() q: unknown) {
    return this.service.report(s.tenantId, validate(DateRange, q));
  }
}

@Module({
  imports: [ReportsModule],
  controllers: [RestaurantController],
  providers: [RestaurantService],
})
export class RestaurantModule {}
