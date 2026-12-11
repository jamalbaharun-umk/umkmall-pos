import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { validate } from '../../common/validation';
import { InsightsModule } from '../../insights/insights.controller';
import { DashboardWidgetsService } from '../../reports/dashboard-widgets.service';
import { ReportsModule } from '../../reports/reports.controller';
import { parseId } from '../../staff/http';
import { CurrentSession } from '../../tenancy/decorators';
import type { PosSession } from '../../tenancy/session';
import { AssistantModule, quotaActorOf } from '../assistant.controller';
import { aiSettings } from '../provider';
import { loadEnv } from '../../config';
import { AutoService } from './auto.service';
import { AutoFacts } from './facts';

const ListQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  perPage: z.coerce.number().int().min(1).max(50).default(10),
});

/**
 * Asisten otomatis (A5, plan 2026-12-11-007). The settings are the owner's; every owner and cashier reads the home
 * cards and the inbox, each seeing only what their permissions allow (`AutoService.viewOf`). Not an agent route.
 */
@Controller('assistant/auto')
export class AutoController {
  private readonly enabled = aiSettings(loadEnv()) !== null;

  constructor(private readonly auto: AutoService) {}

  @Get()
  async getSettings(@CurrentSession() s: PosSession) {
    quotaActorOf(s);
    const st = await this.auto.settings(s.tenantId);
    return {
      ...st,
      aiEnabled: this.enabled,
      monthlyEstimate: AutoService.monthlyEstimate(st),
    };
  }

  @Put()
  async putSettings(@CurrentSession() s: PosSession, @Body() body: unknown) {
    const st = await this.auto.saveSettings(s, body);
    return {
      ...st,
      aiEnabled: this.enabled,
      monthlyEstimate: AutoService.monthlyEstimate(st),
    };
  }

  @Post('prompt/dismiss')
  @HttpCode(204)
  dismiss(@CurrentSession() s: PosSession) {
    return this.auto.dismissPrompt(s);
  }

  @Get('home')
  home(@CurrentSession() s: PosSession) {
    return this.auto.home(s);
  }

  @Get('messages')
  messages(@CurrentSession() s: PosSession, @Query() q: unknown) {
    const { page, perPage } = validate(ListQuery, q);
    return this.auto.messages(s, page, perPage);
  }

  @Post('seen')
  @HttpCode(204)
  seen(@CurrentSession() s: PosSession) {
    return this.auto.markSeen(s);
  }

  @Post('messages/:id/retry')
  @HttpCode(200)
  retry(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.auto.retry(s, parseId(id));
  }
}

@Module({
  imports: [AssistantModule, ReportsModule, InsightsModule],
  controllers: [AutoController],
  providers: [AutoService, AutoFacts, DashboardWidgetsService],
  exports: [AutoService],
})
export class AssistantAutoModule {}
