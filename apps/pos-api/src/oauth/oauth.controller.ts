import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { WindowLimiter } from '../agent/rate-limit';
import { validate } from '../common/validation';
import { CurrentSession, Public } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import {
  OAuthError,
  OAuthErrorFilter,
  OAuthService,
  SCOPES,
  type AuthorizeQuery,
} from './oauth.service';

// Plan 2026-12-13-001. The public half (metadata, registration, authorize, token, revoke) speaks OAuth to MCP clients;
// the owner half answers pos-web's consent page and Pengaturan, Aplikasi AI.

/** Per network address per minute, before any work: registration and authorize are open to anyone. */
export const OAUTH_REQUESTS_PER_MINUTE = 60;

const Approve = z
  .object({
    ticket: z.string().min(1).max(20_000),
    write: z.boolean(),
    pin: z
      .string()
      .regex(/^\d{6}$/, 'PIN harus 6 angka')
      .optional(),
  })
  .strict();
const TicketBody = z.object({ ticket: z.string().min(1).max(20_000) }).strict();

const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

@Controller()
@UseFilters(OAuthErrorFilter)
export class OAuthController {
  private readonly limit = new WindowLimiter(OAUTH_REQUESTS_PER_MINUTE, 60_000);

  constructor(private readonly oauth: OAuthService) {}

  private throttle(req: Request) {
    if (!this.limit.hit(req.ip ?? 'unknown'))
      throw new OAuthError('slow_down', 'Too many requests', 429);
  }

  /** RFC 9728, at the root and at the path of the resource (`/mcp`). */
  @Public()
  @Get([
    '.well-known/oauth-protected-resource',
    '.well-known/oauth-protected-resource/mcp',
  ])
  @Header('Cache-Control', 'public, max-age=300')
  protectedResource() {
    const { issuer, resource } = this.oauth.urls();
    return {
      resource,
      authorization_servers: [issuer],
      scopes_supported: SCOPES,
      bearer_methods_supported: ['header'],
      resource_name: 'Tokolio',
    };
  }

  /** RFC 8414 (and the same document where a client looks for OpenID's). */
  @Public()
  @Get([
    '.well-known/oauth-authorization-server',
    '.well-known/openid-configuration',
  ])
  @Header('Cache-Control', 'public, max-age=300')
  authorizationServer() {
    const { issuer } = this.oauth.urls();
    return {
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      registration_endpoint: `${issuer}/oauth/register`,
      revocation_endpoint: `${issuer}/oauth/revoke`,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: SCOPES,
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    };
  }

  /** RFC 7591, public clients only. Deprecated by MCP 2026-07-28 in favour of metadata documents, still widely used. */
  @Public()
  @Post('oauth/register')
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  async register(@Req() req: Request, @Body() body: unknown) {
    this.throttle(req);
    return this.oauth.register(body && typeof body === 'object' ? body : {});
  }

  @Public()
  @Get('oauth/authorize')
  async authorize(
    @Req() req: Request,
    @Res() res: Response,
    @Query() q: Record<string, unknown>,
  ) {
    this.throttle(req);
    const query: AuthorizeQuery = {
      response_type: str(q.response_type),
      client_id: str(q.client_id),
      redirect_uri: str(q.redirect_uri),
      state: str(q.state),
      scope: str(q.scope),
      code_challenge: str(q.code_challenge),
      code_challenge_method: str(q.code_challenge_method),
      resource: str(q.resource),
    };
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, await this.oauth.authorize(query));
  }

  @Public()
  @Post('oauth/token')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
  async token(@Req() req: Request, @Body() body: unknown) {
    this.throttle(req);
    return this.oauth.token(
      body && typeof body === 'object' ? (body as Record<string, unknown>) : {},
    );
  }

  @Public()
  @Post('oauth/revoke')
  @HttpCode(200)
  async revoke(@Req() req: Request, @Body() body: unknown) {
    this.throttle(req);
    const token =
      body && typeof body === 'object'
        ? str((body as Record<string, unknown>).token)
        : undefined;
    await this.oauth.revokeToken(token);
    return {};
  }

  // The owner's side, called by pos-web with the owner's session.

  @Post('oauth/consent/preview')
  @HttpCode(200)
  async preview(@CurrentSession() s: PosSession, @Body() body: unknown) {
    this.oauth.urls();
    return this.oauth.preview(s, validate(TicketBody, body).ticket);
  }

  @Post('oauth/consent/approve')
  @HttpCode(200)
  async approve(@CurrentSession() s: PosSession, @Body() body: unknown) {
    this.oauth.urls();
    return this.oauth.approve(s, validate(Approve, body));
  }

  @Post('oauth/consent/deny')
  @HttpCode(200)
  async deny(@CurrentSession() s: PosSession, @Body() body: unknown) {
    this.oauth.urls();
    return this.oauth.deny(s, validate(TicketBody, body).ticket);
  }

  @Get('oauth/grants')
  async grants(@CurrentSession() s: PosSession) {
    return { ...(await this.oauth.list(s)), on: this.on() };
  }

  @Post('oauth/grants/:id/revoke')
  @HttpCode(200)
  async revokeGrant(@CurrentSession() s: PosSession, @Param('id') id: string) {
    // Not an id at all: the same 404 as another store's grant.
    const uuid = z.string().uuid().safeParse(id);
    return this.oauth.revokeByOwner(
      s,
      uuid.success ? uuid.data : '00000000-0000-0000-0000-000000000000',
    );
  }

  /** Whether OAuth is set up here, and the address MCP clients connect to. */
  private on() {
    try {
      return { mcpUrl: this.oauth.urls().resource };
    } catch {
      return null;
    }
  }
}
