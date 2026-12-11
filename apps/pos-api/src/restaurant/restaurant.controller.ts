import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Post,
  Put,
  Query,
} from '@nestjs/common';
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

  /** Design 74's dashboard card; the dashboard shows it to whoever sets the store up. */
  @Get('setup')
  @RequirePermission('catalog.manage')
  setup(@CurrentSession() s: PosSession) {
    return this.service.setup(s.tenantId);
  }

  /** A till's test print succeeded (design 78): any till may report it. */
  @HelperRoute()
  @Post('setup/printer')
  @HttpCode(204)
  async printer(@CurrentSession() s: PosSession) {
    await this.service.printerReady(s.tenantId);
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
