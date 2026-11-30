import {
  Body,
  Controller,
  Get,
  Headers,
  Module,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { validate } from '../common/validation';
import type { CashCorrectionTarget } from '../db/schema';
import { IdempotencyKey } from '../sales/sales.schemas';
import { ShiftsModule } from '../shifts/shifts.module';
import { parseId } from '../staff/http';
import { RequirePermission } from '../staff/require-permission';
import { StoreCashDepositsService } from '../store-cash/store-cash-deposits.service';
import { CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import { VoidPins } from '../void/void-pin';
import {
  CancelInput,
  CashCorrectionsService,
  CorrectInput,
} from './cash-corrections.service';

const keyOf = (key: unknown) =>
  validate(z.object({ idempotencyKey: IdempotencyKey }), {
    idempotencyKey: key,
  }).idempotencyKey;

/**
 * UMK-2173 "Batalkan" and "Koreksi" of a drawer entry (`sales.create`, the permission that records one) and of a
 * collector deposit (`store_cash.manage`, the one that receives it). Never an agent route.
 */
@Controller()
export class CashCorrectionsController {
  constructor(private readonly corrections: CashCorrectionsService) {}

  @Get('cash-corrections/reasons')
  reasons() {
    return this.corrections.reasons();
  }

  // The approver picker of Koreksi (a closed shift's correction needs a second person's PIN).
  @Get('cash-corrections/approvers')
  approvers(@CurrentSession() s: PosSession) {
    return this.corrections.approvers(s);
  }

  @Get('shifts/cash-entries/:id')
  @RequirePermission('sales.create')
  readEntry(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.corrections.read(s, 'manual_entry', parseId(id));
  }

  @Post('shifts/cash-entries/:id/cancel')
  @RequirePermission('sales.create')
  cancelEntry(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Headers('idempotency-key') key: unknown,
    @Body() body: unknown,
  ) {
    return this.cancel(s, 'manual_entry', id, key, body);
  }

  @Post('shifts/cash-entries/:id/correct')
  @RequirePermission('sales.create')
  correctEntry(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Headers('idempotency-key') key: unknown,
    @Body() body: unknown,
  ) {
    return this.correct(s, 'manual_entry', id, key, body);
  }

  @Get('store-cash/deposits/:id')
  @RequirePermission('store_cash.manage')
  readDeposit(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.corrections.read(s, 'collector_deposit', parseId(id));
  }

  @Post('store-cash/deposits/:id/cancel')
  @RequirePermission('store_cash.manage')
  cancelDeposit(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Headers('idempotency-key') key: unknown,
    @Body() body: unknown,
  ) {
    return this.cancel(s, 'collector_deposit', id, key, body);
  }

  @Post('store-cash/deposits/:id/correct')
  @RequirePermission('store_cash.manage')
  correctDeposit(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Headers('idempotency-key') key: unknown,
    @Body() body: unknown,
  ) {
    return this.correct(s, 'collector_deposit', id, key, body);
  }

  private cancel(
    s: PosSession,
    type: CashCorrectionTarget,
    id: string,
    key: unknown,
    body: unknown,
  ) {
    const target = parseId(id);
    return this.corrections.cancel(
      s,
      type,
      target,
      keyOf(key),
      validate(CancelInput, body),
    );
  }

  private correct(
    s: PosSession,
    type: CashCorrectionTarget,
    id: string,
    key: unknown,
    body: unknown,
  ) {
    const target = parseId(id);
    return this.corrections.correct(
      s,
      type,
      target,
      keyOf(key),
      validate(CorrectInput, body),
    );
  }
}

@Module({
  imports: [ShiftsModule],
  controllers: [CashCorrectionsController],
  providers: [CashCorrectionsService, VoidPins, StoreCashDepositsService],
})
export class CashCorrectionsModule {}
