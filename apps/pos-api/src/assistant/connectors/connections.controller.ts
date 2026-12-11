import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Module,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { validate } from '../../common/validation';
import { loadEnv } from '../../config';
import { CurrentSession } from '../../tenancy/decorators';
import type { PosSession } from '../../tenancy/session';
import { hasPermission } from '../../staff/require-permission';
import { CONNECTOR_IDS, PERSONA_IDS } from '../personas';
import { ACTION_IDS } from './actions';
import { composioClientOf } from './composio.client';
import { QuotaService } from '../quota.service';
import {
  COMPOSIO_API,
  ConnectionsService,
  parseAuthConfigs,
} from './connections.service';

const connectorOf = (id: string) => validate(z.enum(CONNECTOR_IDS), id);

function ownerOnly(s: PosSession) {
  if (s.kind !== 'owner')
    throw new ForbiddenException({
      message: 'Hanya pemilik yang mengatur koneksi.',
    });
}

/**
 * Pengaturan > Asisten POS > Koneksi (A6, design 82). Owner only; the log of approved outbound actions is the
 * owner's too. Not an agent route, not a helper route.
 */
@Controller('assistant')
export class ConnectionsController {
  constructor(private readonly connections: ConnectionsService) {}

  @Get('connections')
  list(@CurrentSession() s: PosSession) {
    ownerOnly(s);
    return this.connections.list(s.tenantId);
  }

  @Post('connections/:id/connect')
  @HttpCode(200)
  connect(
    @CurrentSession() s: PosSession,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const { callbackUrl } = validate(
      z.object({ callbackUrl: z.string().max(300) }).strict(),
      body,
    );
    return this.connections.connect(s, connectorOf(id), callbackUrl);
  }

  @Post('connections/:id/refresh')
  @HttpCode(200)
  refresh(@CurrentSession() s: PosSession, @Param('id') id: string) {
    return this.connections.refresh(s, connectorOf(id));
  }

  @Delete('connections/:id')
  @HttpCode(204)
  async disconnect(@CurrentSession() s: PosSession, @Param('id') id: string) {
    await this.connections.disconnect(s, connectorOf(id));
  }

  /** Simpan on a connector card (A6): the action runs once with the person's own permissions. */
  @Post('connections/actions/:action')
  @HttpCode(200)
  runAction(
    @CurrentSession() s: PosSession,
    @Param('action') action: string,
    @Body() body: unknown,
  ) {
    if (s.kind !== 'owner' && s.kind !== 'cashier')
      throw new ForbiddenException();
    const a = validate(z.enum(ACTION_IDS), action);
    const v = validate(
      z
        .object({
          persona: z.enum(PERSONA_IDS),
          input: z.record(z.unknown()),
        })
        .strict(),
      body,
    );
    return this.connections.runAction(
      s,
      (p) => hasPermission(s, p),
      a,
      v.persona,
      v.input,
    );
  }

  /** "Buka WhatsApp" and other actions the person approved on their own device: one log row each. */
  @Post('outbound')
  @HttpCode(204)
  async outbound(@CurrentSession() s: PosSession, @Body() body: unknown) {
    if (s.kind !== 'owner' && s.kind !== 'cashier')
      throw new ForbiddenException();
    const v = validate(
      z
        .object({
          persona: z.enum(PERSONA_IDS).nullable(),
          connector: z.literal('whatsapp'),
          action: z.literal('open_whatsapp'),
          target: z.string().min(1).max(120),
        })
        .strict(),
      body,
    );
    await this.connections.logOutbound(s, {
      ...v,
      action: 'Buka pesan WhatsApp',
    });
  }

  @Get('outbound')
  log(@CurrentSession() s: PosSession, @Query() q: unknown) {
    ownerOnly(s);
    const { page, perPage } = validate(
      z.object({
        page: z.coerce.number().int().min(1).default(1),
        perPage: z.coerce.number().int().min(1).max(50).default(20),
      }),
      q,
    );
    return this.connections.outboundLog(s.tenantId, page, perPage);
  }
}

@Module({
  controllers: [ConnectionsController],
  providers: [
    ConnectionsService,
    // Each Composio call is charged credits (stateless over the database, so its own instance here is the same).
    QuotaService,
    {
      provide: COMPOSIO_API,
      useFactory: () => {
        const env = loadEnv();
        return {
          api: composioClientOf(env),
          authConfigs: parseAuthConfigs(env.COMPOSIO_AUTH_CONFIGS),
        };
      },
    },
  ],
  exports: [ConnectionsService],
})
export class AssistantConnectorsModule {}
