import { Controller, ForbiddenException, Get, Module } from '@nestjs/common';
import { BusinessHealthModule } from '../business-health/business-health.controller';
import { BusinessHealthService } from '../business-health/business-health.service';
import { CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';

/**
 * Licensed lenders that agreed to Tokolio's rules (design 86). Empty: no partner yet, so no data is ever shared and
 * no consent button is shown. A partner is added only with an owner decision and a signed agreement (POJK 29/2024:
 * the POS never scores credit).
 */
export const LENDING_PARTNERS: readonly {
  id: string;
  name: string;
  licence: string;
  sharia: boolean;
}[] = [];

/** G4a/G4b "Modal usaha" (plan 2026-12-15-004): the owner's page only. No offer, no score, nothing sent. */
@Controller('financing')
export class FinancingController {
  constructor(private readonly health: BusinessHealthService) {}

  @Get()
  async facts(@CurrentSession() s: PosSession) {
    if (s.kind !== 'owner') throw new ForbiddenException();
    return {
      ...(await this.health.financingFacts(s.tenantId)),
      partners: LENDING_PARTNERS,
    };
  }
}

@Module({
  imports: [BusinessHealthModule],
  controllers: [FinancingController],
})
export class FinancingModule {}
