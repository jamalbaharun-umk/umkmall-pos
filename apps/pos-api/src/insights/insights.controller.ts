import { Controller, Get, Module, Query } from '@nestjs/common';
import { validate } from '../common/validation';
import { RecipesModule } from '../recipes/recipes.controller';
import { DashboardWidgetsService } from '../reports/dashboard-widgets.service';
import { ReportsModule } from '../reports/reports.controller';
import { RequirePermission } from '../staff/require-permission';
import { AgentRoute, CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import {
  GoalOutcomeInput,
  PromoInput,
  VoucherReportInput,
} from './insights.schemas';
import { InsightsService } from './insights.service';

/**
 * UMKMall V3 (New Teman AI) reads (plan 2026-12-03-001): figures for the goal report, the alerts behind nudges,
 * promotion candidates and the business profile. Store figures, so `reports.view`; the agent reaches them through
 * its tools (`goal_outcome`, `business_alerts`, `promo_candidates`, `business_context`).
 */
@Controller('insights')
@RequirePermission('reports.view')
export class InsightsController {
  constructor(private readonly insights: InsightsService) {}

  @AgentRoute()
  @Get('goal-outcome')
  goalOutcome(@CurrentSession() s: PosSession, @Query() query: unknown) {
    return this.insights.goalOutcome(
      s.tenantId,
      validate(GoalOutcomeInput, query),
    );
  }

  @AgentRoute()
  @Get('alerts')
  alerts(@CurrentSession() s: PosSession) {
    return this.insights.alerts(s.tenantId);
  }

  @AgentRoute()
  @Get('promo-candidates')
  promoCandidates(@CurrentSession() s: PosSession, @Query() query: unknown) {
    return this.insights.promoCandidates(
      s.tenantId,
      validate(PromoInput, query).limit,
    );
  }

  @AgentRoute()
  @Get('vouchers')
  vouchers(@CurrentSession() s: PosSession, @Query() query: unknown) {
    return this.insights.voucherReport(
      s.tenantId,
      validate(VoucherReportInput, query),
    );
  }

  @AgentRoute()
  @Get('business-profile')
  businessProfile(@CurrentSession() s: PosSession) {
    return this.insights.businessProfile(s.tenantId);
  }
}

@Module({
  imports: [ReportsModule, RecipesModule],
  controllers: [InsightsController],
  providers: [InsightsService, DashboardWidgetsService],
  exports: [InsightsService],
})
export class InsightsModule {}
