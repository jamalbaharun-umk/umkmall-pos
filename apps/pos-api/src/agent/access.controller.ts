import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { validate } from '../common/validation';
import { RequirePermission } from '../staff/require-permission';
import { AgentRoute, CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import { VoidPins } from '../void/void-pin';
import { AgentUsage } from './usage';

const DAY_MS = 24 * 60 * 60 * 1000;
const ActivityQuery = z
  .object({
    days: z.coerce
      .number({ invalid_type_error: 'Jumlah hari harus berupa angka' })
      .int('Jumlah hari harus bilangan bulat')
      .min(1, 'Minimal 1 hari')
      .max(90, 'Maksimal 90 hari')
      .default(7),
    limit: z.coerce.number().int().min(1).max(500).default(100),
  })
  .strict();

/** V3-06 "Mencatat": on needs the owner's PIN every time (never remembered); off needs nothing. */
const WriteSwitch = z.discriminatedUnion('enabled', [
  z
    .object({
      enabled: z.literal(true),
      pin: z.string().regex(/^\d{6}$/, 'PIN harus 6 angka'),
    })
    .strict(),
  z.object({ enabled: z.literal(false) }).strict(),
]);

/** What UMKMall's agent did in this store, and the owner's switch to cut it off (New Teman AI consent). */
@Controller('agent')
export class AgentAccessController {
  constructor(
    private readonly usage: AgentUsage,
    private readonly pins: VoidPins,
  ) {}

  @AgentRoute()
  @Get('activity')
  @RequirePermission('reports.view')
  async activity(@CurrentSession() s: PosSession, @Query() query: unknown) {
    const { days, limit } = validate(ActivityQuery, query);
    const to = new Date();
    return {
      data: await this.usage.list(
        s.tenantId,
        new Date(to.getTime() - days * DAY_MS),
        to,
        limit,
      ),
    };
  }

  /**
   * The owner turns UMKMall's agent off: every session issued so far is refused now, and no new one is issued until
   * the owner turns it on again (`POST /agent/access/enable`).
   */
  @Post('access/revoke')
  @HttpCode(200)
  async revoke(@CurrentSession() s: PosSession) {
    if (s.kind !== 'owner') throw new ForbiddenException();
    return {
      enabled: false,
      revokedBefore: await this.usage.revokeAll(s),
    };
  }

  @Post('access/enable')
  @HttpCode(200)
  async enable(@CurrentSession() s: PosSession) {
    if (s.kind !== 'owner') throw new ForbiddenException();
    await this.usage.enable(s);
    return { enabled: true };
  }

  /**
   * V3-06: "Mencatat" (write) for UMKMall's agent. On checks the owner's PIN (same count, lock and answers as the
   * owner's other approvals) and turns "Membaca" on with it; off applies at every session's next request.
   */
  @Put('access/write')
  async setWrite(@CurrentSession() s: PosSession, @Body() body: unknown) {
    if (s.kind !== 'owner') throw new ForbiddenException();
    const input = validate(WriteSwitch, body);
    if (input.enabled)
      await this.pins.verifyOwner(s.tenantId, s.actorId, input.pin);
    await this.usage.setWrite(s, input.enabled);
    return this.answer(s.tenantId);
  }

  @Get('access')
  async access(@CurrentSession() s: PosSession) {
    if (s.kind !== 'owner') throw new ForbiddenException();
    return this.answer(s.tenantId);
  }

  /** `enabled` is "Membaca" (kept for older screens), `read` and `write` the two switches. */
  private async answer(tenantId: string) {
    const { read, write } = await this.usage.access(tenantId);
    return { enabled: read, read, write };
  }
}
