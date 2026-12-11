import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Module,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { validate } from '../common/validation';
import { SalesModule } from '../sales/sales.module';
import { parseId } from '../staff/http';
import { RequirePermission } from '../staff/require-permission';
import { CurrentSession, HelperRoute } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import { KitchenService, PrintedInput, StationInput } from './kitchen.service';

/** UMK-2385 RM6 (design 77): Pengaturan > Tiket dapur. */
@Controller('kitchen/stations')
export class KitchenStationsController {
  constructor(private readonly kitchen: KitchenService) {}

  /** Every till reads it: the device maps each station to a printer. */
  @HelperRoute()
  @Get()
  list(@CurrentSession() s: PosSession) {
    return this.kitchen.stations(s.tenantId);
  }

  @Post()
  @RequirePermission('catalog.manage')
  create(@CurrentSession() s: PosSession, @Body() body: unknown) {
    return this.kitchen.create(s.tenantId, validate(StationInput, body));
  }

  @Patch(':id')
  @RequirePermission('catalog.manage')
  update(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.kitchen.update(
      s.tenantId,
      parseId(id),
      validate(StationInput, body),
    );
  }

  @Delete(':id')
  @RequirePermission('catalog.manage')
  remove(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.kitchen.remove(s.tenantId, parseId(id));
  }
}

/** A sale's kitchen tickets, as the receipt is read: by its cashier, or the store's with reports.view. */
@Controller('sales/:id/kitchen-tickets')
export class KitchenTicketsController {
  constructor(private readonly kitchen: KitchenService) {}

  @HelperRoute()
  @Get()
  tickets(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.kitchen.tickets(s, parseId(id));
  }

  @HelperRoute()
  @Post(':stationId/printed')
  @HttpCode(200)
  printed(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Param('stationId') stationId: string,
    @Body() body: unknown,
  ) {
    return this.kitchen.printed(
      s,
      parseId(id),
      parseId(stationId),
      validate(PrintedInput, body ?? {}),
    );
  }
}

@Module({
  imports: [SalesModule],
  controllers: [KitchenStationsController, KitchenTicketsController],
  providers: [KitchenService],
})
export class KitchenModule {}
