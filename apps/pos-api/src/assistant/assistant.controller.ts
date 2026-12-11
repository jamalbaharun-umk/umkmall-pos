import { Controller, ForbiddenException, Get, Module } from '@nestjs/common';
import { loadEnv } from '../config';
import { CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import { aiSettings } from './provider';
import { QuotaService, type QuotaActor } from './quota.service';

/** Owners and cashiers have the assistant; UMKMall's agent and a helper at the till do not. */
export function quotaActorOf(s: PosSession): QuotaActor {
  if (s.kind !== 'owner' && s.kind !== 'cashier')
    throw new ForbiddenException();
  return { tenantId: s.tenantId, kind: s.kind, id: s.actorId };
}

/**
 * Asisten POS (plan 2026-12-11-001). A1: the store's quota. Every owner and cashier may read it (the assistant
 * screen shows what is left); no permission is needed to read. Not an agent route, not a helper route.
 */
@Controller('assistant')
export class AssistantController {
  private readonly enabled = aiSettings(loadEnv()) !== null;

  constructor(private readonly quota: QuotaService) {}

  @Get('quota')
  async getQuota(@CurrentSession() s: PosSession) {
    const actor = quotaActorOf(s);
    return {
      enabled: this.enabled,
      ...(await this.quota.balance(actor.tenantId)),
    };
  }
}

@Module({
  controllers: [AssistantController],
  providers: [QuotaService],
  exports: [QuotaService],
})
export class AssistantModule {}
