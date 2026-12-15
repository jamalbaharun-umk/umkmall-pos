import { Controller, Get, Module, Query } from '@nestjs/common';
import { validate } from '../common/validation';
import { RequirePermission } from '../staff/require-permission';
import { CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import { RestockQuery, RestockService } from './restock.service';

/**
 * G1a "Daftar belanja": the reorder list behind `purchasing.manage` (it shows costs and suppliers' numbers).
 * Read only; a group becomes a draft purchase through POST /purchasing/orders.
 */
@Controller('restock')
@RequirePermission('purchasing.manage')
export class RestockController {
  constructor(private readonly restock: RestockService) {}

  @Get()
  list(@CurrentSession() s: PosSession, @Query() query: unknown) {
    return this.restock.list(s.tenantId, validate(RestockQuery, query));
  }
}

@Module({
  controllers: [RestockController],
  providers: [RestockService],
  exports: [RestockService],
})
export class RestockModule {}
