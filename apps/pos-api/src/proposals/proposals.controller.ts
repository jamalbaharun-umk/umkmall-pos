import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { validate } from '../common/validation';
import { RestockModule } from '../restock/restock.controller';
import { hasPermission, RequirePermission } from '../staff/require-permission';
import { CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import {
  DismissInput,
  OutreachInput,
  PriceInput,
  ProposalsService,
  SettingsInput,
} from './proposals.service';

/** What a card's actions need: the win-back card shows customers' names and phones, so it also needs members.manage. */
const KIND_PERMISSIONS = {
  price: ['reports.view'],
  winback: ['reports.view', 'members.manage'],
  kasbon: ['receivables.manage'],
  restock: ['purchasing.manage'],
} as const;
const mayAct = (s: PosSession, kind: keyof typeof KIND_PERMISSIONS) =>
  KIND_PERMISSIONS[kind].every((p) => hasPermission(s, p));

/** G2a "Usulan asisten" (plan 2026-12-15-002). Each card is gated by what it shows; see ProposalsService. */
@Controller('proposals')
export class ProposalsController {
  constructor(private readonly proposals: ProposalsService) {}

  @Get()
  list(@CurrentSession() s: PosSession) {
    if (
      !['reports.view', 'receivables.manage'].some((p) =>
        hasPermission(s, p as 'reports.view'),
      )
    )
      throw new ForbiddenException();
    return this.proposals.list(s);
  }

  @Post('dismiss')
  @HttpCode(200)
  dismiss(@CurrentSession() s: PosSession, @Body() body: unknown) {
    const input = validate(DismissInput, body);
    if (!mayAct(s, input.kind)) throw new ForbiddenException();
    return this.proposals.dismiss(s.tenantId, input);
  }

  @Post('dismiss/undo')
  @HttpCode(200)
  undismiss(@CurrentSession() s: PosSession, @Body() body: unknown) {
    const input = validate(DismissInput, body);
    if (!mayAct(s, input.kind)) throw new ForbiddenException();
    return this.proposals.undismiss(s.tenantId, input);
  }

  @Post('outreach')
  @HttpCode(200)
  outreach(@CurrentSession() s: PosSession, @Body() body: unknown) {
    const input = validate(OutreachInput, body);
    if (!mayAct(s, input.kind)) throw new ForbiddenException();
    return this.proposals.outreach(s, input);
  }

  @Post('price')
  @RequirePermission('catalog.manage')
  price(@CurrentSession() s: PosSession, @Body() body: unknown) {
    return this.proposals.changePrice(s, validate(PriceInput, body));
  }

  @Post('price/:id/undo')
  @HttpCode(200)
  @RequirePermission('catalog.manage')
  undo(
    @CurrentSession() s: PosSession,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.proposals.undoPrice(s, id);
  }

  @Get('price-changes/recent')
  @RequirePermission('sales.create')
  recent(@CurrentSession() s: PosSession) {
    return this.proposals.recentChanges(s.tenantId);
  }

  @Get('settings')
  @RequirePermission('reports.view')
  async settings(@CurrentSession() s: PosSession) {
    return { priceTargetPercent: await this.proposals.target(s.tenantId) };
  }

  @Put('settings')
  @RequirePermission('catalog.manage')
  setSettings(@CurrentSession() s: PosSession, @Body() body: unknown) {
    return this.proposals.setTarget(s.tenantId, validate(SettingsInput, body));
  }
}

@Module({
  imports: [RestockModule],
  controllers: [ProposalsController],
  providers: [ProposalsService],
})
export class ProposalsModule {}
