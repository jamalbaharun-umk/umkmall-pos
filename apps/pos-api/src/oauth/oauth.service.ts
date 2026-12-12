import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Response } from 'express';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { recordAudit } from '../audit/record';
import { loadEnv } from '../config';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import { oauthCodes, oauthGrants, oauthRefreshTokens } from '../db/schema';
import {
  signOAuthTicket,
  signRegisteredClient,
  signSession,
  verifyOAuthTicket,
  verifyRegisteredClient,
  verifySession,
  type AgentScope,
  type OAuthTicket,
  type PosSession,
} from '../tenancy/session';
import { VoidPins } from '../void/void-pin';
import { ClientMetadataFetcher, metadataUrl } from './client-metadata';
import { acceptableRedirect, isLoopback, redirectMatches } from './redirect';

// Plan 2026-12-13-001: the OAuth 2.1 authorization server behind `/mcp`, for any MCP client (Claude, Codex, Hermes...).

export const ACCESS_TOKEN_SECONDS = 60 * 60;
export const CODE_SECONDS = 5 * 60;
export const REFRESH_TOKEN_DAYS = 60;
export const SCOPES: readonly AgentScope[] = ['pos.read', 'pos.write'];
const DAY_MS = 24 * 60 * 60 * 1000;

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const opaque = (prefix: string) =>
  `${prefix}${randomBytes(32).toString('base64url')}`;

/** An OAuth error answer (RFC 6749 5.2): `{ error, error_description }`, never internals. */
export class OAuthError extends HttpException {
  constructor(error: string, description: string, status = 400) {
    super({ error, error_description: description }, status);
  }
}

/** Sends an OAuth error as RFC 6749 wants it (the app's error filter would drop `error`). */
@Catch(OAuthError)
export class OAuthErrorFilter implements ExceptionFilter {
  catch(err: OAuthError, host: ArgumentsHost) {
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(err.getStatus())
      .setHeader('Cache-Control', 'no-store')
      .json(err.getResponse());
  }
}

export type OAuthUrls = {
  issuer: string;
  resource: string;
  consentUrl: string;
};

/** The configured URLs, or null when OAuth is off (both variables unset). */
export function oauthUrls(
  env: {
    POS_OAUTH_ISSUER?: string;
    POS_OAUTH_CONSENT_URL?: string;
  } = loadEnv(),
): OAuthUrls | null {
  if (!env.POS_OAUTH_ISSUER || !env.POS_OAUTH_CONSENT_URL) return null;
  const issuer = env.POS_OAUTH_ISSUER.replace(/\/+$/, '');
  return {
    issuer,
    resource: `${issuer}/mcp`,
    consentUrl: env.POS_OAUTH_CONSENT_URL,
  };
}

type Client = {
  clientId: string;
  name: string;
  /** Shown to the owner: the metadata document's host, or for a registered client the redirect's. */
  host: string;
  clientUri?: string;
  redirectUris: string[];
  /** Registered clients name themselves: the consent screen says the name is unchecked. */
  selfNamed: boolean;
};

export type AuthorizeQuery = {
  response_type?: string;
  client_id?: string;
  redirect_uri?: string;
  state?: string;
  scope?: string;
  code_challenge?: string;
  code_challenge_method?: string;
  resource?: string;
};

const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

@Injectable()
export class OAuthService {
  private readonly secret = loadEnv().POS_SESSION_SECRET;

  constructor(
    @InjectDb() private readonly db: Db,
    private readonly metadata: ClientMetadataFetcher,
    private readonly pins: VoidPins,
  ) {}

  urls(): OAuthUrls {
    const u = oauthUrls();
    if (!u) throw new NotFoundException();
    return u;
  }

  /** RFC 8707: the token's resource is this MCP server, written with or without a trailing slash, or its origin. */
  resourceOf(requested: string | undefined): string | null {
    const { issuer, resource } = this.urls();
    if (requested === undefined || requested === '') return resource;
    const r = requested.replace(/\/+$/, '');
    return r === resource || r === issuer ? resource : null;
  }

  async register(body: {
    client_name?: unknown;
    redirect_uris?: unknown;
    token_endpoint_auth_method?: unknown;
    grant_types?: unknown;
  }) {
    const uris = body.redirect_uris;
    if (
      !Array.isArray(uris) ||
      uris.length === 0 ||
      uris.length > 10 ||
      uris.some((u) => typeof u !== 'string' || !acceptableRedirect(u))
    )
      throw new OAuthError(
        'invalid_redirect_uri',
        'redirect_uris must be https, loopback http or a private-use scheme',
      );
    const method = body.token_endpoint_auth_method;
    if (method !== undefined && method !== 'none')
      throw new OAuthError(
        'invalid_client_metadata',
        'only public clients (token_endpoint_auth_method none) are supported',
      );
    const grants = body.grant_types;
    if (
      grants !== undefined &&
      (!Array.isArray(grants) ||
        grants.some((g) => g !== 'authorization_code' && g !== 'refresh_token'))
    )
      throw new OAuthError(
        'invalid_client_metadata',
        'grant_types may be authorization_code and refresh_token only',
      );
    const rawName =
      typeof body.client_name === 'string' ? body.client_name.trim() : '';
    // Control characters never reach the consent screen.
    const name = rawName.replace(/\p{Cc}/gu, '').slice(0, 100) || 'Aplikasi AI';
    const redirectUris = uris as string[];
    const clientId = await signRegisteredClient(
      { name, redirectUris },
      this.secret,
    );
    return {
      client_id: clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: name,
      redirect_uris: redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    };
  }

  /** The client behind an id: a metadata document (fetched) or a registered client (verified). */
  async client(clientId: string): Promise<Client | { error: string }> {
    const registered = await verifyRegisteredClient(clientId, this.secret);
    if (registered) {
      const first = acceptableRedirect(registered.redirectUris[0]);
      return {
        clientId,
        name: registered.name,
        host: first
          ? isLoopback(first)
            ? 'aplikasi di komputer ini'
            : first.host || first.protocol.replace(/:$/, '')
          : 'tidak dikenal',
        redirectUris: registered.redirectUris,
        selfNamed: true,
      };
    }
    if (!metadataUrl(clientId)) return { error: 'invalid_client' };
    const doc = await this.metadata.get(clientId);
    if ('error' in doc) return doc;
    return {
      clientId,
      name: doc.name,
      host: new URL(clientId).host,
      clientUri: doc.clientUri,
      redirectUris: doc.redirectUris,
      selfNamed: false,
    };
  }

  /**
   * GET /oauth/authorize. Answers where the browser goes next: the consent page with a ticket, the consent page with
   * an error code (the client or its redirect could not be trusted: never redirect there), or the client's redirect
   * with an OAuth error.
   */
  async authorize(q: AuthorizeQuery): Promise<string> {
    const { consentUrl, issuer } = this.urls();
    const toConsent = (params: Record<string, string>) => {
      const u = new URL(consentUrl);
      for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
      return u.toString();
    };
    if (!q.client_id) return toConsent({ galat: 'invalid_client' });
    const client = await this.client(q.client_id);
    if ('error' in client) return toConsent({ galat: client.error });
    const redirectUri =
      q.redirect_uri ??
      (client.redirectUris.length === 1 ? client.redirectUris[0] : undefined);
    if (!redirectUri || !redirectMatches(redirectUri, client.redirectUris))
      return toConsent({ galat: 'invalid_redirect_uri' });

    const back = (error: string, description: string) => {
      const u = new URL(redirectUri);
      u.searchParams.set('error', error);
      u.searchParams.set('error_description', description);
      if (q.state) u.searchParams.set('state', q.state);
      u.searchParams.set('iss', issuer);
      return u.toString();
    };
    if (q.response_type !== 'code')
      return back('unsupported_response_type', 'response_type must be code');
    if (q.code_challenge_method !== 'S256' || !q.code_challenge)
      return back('invalid_request', 'PKCE with S256 is required');
    if (!CHALLENGE.test(q.code_challenge))
      return back('invalid_request', 'code_challenge is not a S256 challenge');
    if (q.state !== undefined && q.state.length > 1000)
      return back('invalid_request', 'state is too long');
    const resource = this.resourceOf(q.resource);
    if (!resource)
      return back('invalid_target', 'resource is not this MCP server');
    // Unknown scopes are ignored; no scope asks for both (the owner still decides on writing).
    const asked = (q.scope ?? '').split(/\s+/).filter(Boolean);
    const scopes: AgentScope[] =
      asked.length === 0 || asked.includes('pos.write')
        ? ['pos.read', 'pos.write']
        : ['pos.read'];
    if (
      asked.length > 0 &&
      !asked.some((s) => SCOPES.includes(s as AgentScope))
    )
      return back('invalid_scope', 'scope must be pos.read and/or pos.write');

    const ticket = await signOAuthTicket(
      {
        clientId: client.clientId,
        clientName: client.name,
        clientHost: client.host,
        ...(client.clientUri && { clientUri: client.clientUri }),
        redirectUri,
        ...(q.state !== undefined && { state: q.state }),
        codeChallenge: q.code_challenge,
        resource,
        scopes,
      },
      this.secret,
    );
    return toConsent({ t: ticket });
  }

  private async ticket(raw: unknown): Promise<OAuthTicket> {
    const t =
      typeof raw === 'string' && raw.length < 20_000
        ? await verifyOAuthTicket(raw, this.secret)
        : null;
    if (!t)
      throw new HttpException(
        {
          message:
            'Permintaan menghubungkan aplikasi sudah kedaluwarsa. Mulai lagi dari aplikasinya.',
          code: 'ticket_expired',
        },
        410,
      );
    return t;
  }

  private static ownerOnly(s: PosSession) {
    if (s.kind !== 'owner')
      throw new HttpException(
        {
          message: 'Hanya pemilik toko yang bisa menghubungkan aplikasi AI.',
          code: 'owner_only',
        },
        403,
      );
  }

  /** What the consent screen shows. */
  async preview(s: PosSession, raw: unknown) {
    OAuthService.ownerOnly(s);
    const t = await this.ticket(raw);
    const redirect = new URL(t.redirectUri);
    const local = isLoopback(redirect);
    const registered = await verifyRegisteredClient(t.clientId, this.secret);
    const clientHost = metadataUrl(t.clientId)?.hostname;
    return {
      clientName: t.clientName,
      clientHost: t.clientHost,
      clientUri: t.clientUri ?? null,
      // Registered clients name themselves; a metadata document's name is vouched for by its host.
      nameChecked: !registered,
      redirectHost: local
        ? null
        : redirect.host || redirect.protocol.replace(/:$/, ''),
      redirectLocal: local,
      // A redirect to another host than the client's own (and not this computer) is worth a second look.
      redirectElsewhere:
        !local &&
        !!clientHost &&
        redirect.hostname !== clientHost &&
        !redirect.hostname.endsWith(`.${clientHost}`),
      canWrite: t.scopes.includes('pos.write'),
    };
  }

  private redirectWith(t: OAuthTicket, params: Record<string, string>) {
    const u = new URL(t.redirectUri);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    if (t.state !== undefined) u.searchParams.set('state', t.state);
    u.searchParams.set('iss', this.urls().issuer);
    return u.toString();
  }

  /** The owner says yes: a grant, its audit row and a code, in one transaction. Writing needs the owner's PIN. */
  async approve(
    s: PosSession,
    input: { ticket: string; write: boolean; pin?: string },
  ) {
    OAuthService.ownerOnly(s);
    const t = await this.ticket(input.ticket);
    if (input.write && !t.scopes.includes('pos.write'))
      throw new HttpException(
        { message: 'Aplikasi ini hanya meminta izin membaca.' },
        422,
      );
    if (input.write) {
      if (!input.pin)
        throw new HttpException(
          {
            message: 'Masukkan PIN pemilik untuk mengizinkan mencatat',
            errors: { pin: ['Masukkan PIN pemilik'] },
          },
          422,
        );
      await this.pins.verifyOwner(s.tenantId, s.actorId, input.pin);
    }
    const scopes: AgentScope[] = input.write
      ? ['pos.read', 'pos.write']
      : ['pos.read'];
    const code = opaque('tkc_');
    await this.db.transaction(async (tx) => {
      const [grant] = await tx
        .insert(oauthGrants)
        .values({
          tenantId: s.tenantId,
          actorId: s.actorId,
          clientId: t.clientId,
          clientName: t.clientName,
          clientHost: t.clientHost,
          scopes,
        })
        .returning({ id: oauthGrants.id });
      await tx.insert(oauthCodes).values({
        tenantId: s.tenantId,
        grantId: grant.id,
        codeHash: sha256(code),
        clientId: t.clientId,
        redirectUri: t.redirectUri,
        codeChallenge: t.codeChallenge,
        resource: t.resource,
        expiresAt: new Date(Date.now() + CODE_SECONDS * 1000),
      });
      await recordAudit(tx, s, 'agent_app_connect', {
        target: { type: 'oauth_grant', id: grant.id, label: t.clientName },
        details: { scopes },
      });
    });
    return { redirectTo: this.redirectWith(t, { code }) };
  }

  async deny(s: PosSession, raw: unknown) {
    OAuthService.ownerOnly(s);
    const t = await this.ticket(raw);
    return {
      redirectTo: this.redirectWith(t, {
        error: 'access_denied',
        error_description: 'The store owner said no',
      }),
    };
  }

  /** POST /oauth/token. */
  async token(body: Record<string, unknown>) {
    this.urls();
    const str = (k: string) =>
      typeof body[k] === 'string' ? body[k] : undefined;
    const grantType = str('grant_type');
    if (grantType === 'authorization_code') return this.exchangeCode(str);
    if (grantType === 'refresh_token') return this.refresh(str);
    throw new OAuthError(
      'unsupported_grant_type',
      'grant_type must be authorization_code or refresh_token',
    );
  }

  private async exchangeCode(str: (k: string) => string | undefined) {
    const code = str('code');
    const clientId = str('client_id');
    const verifier = str('code_verifier');
    const redirectUri = str('redirect_uri');
    if (!code || !clientId || !verifier || !redirectUri)
      throw new OAuthError(
        'invalid_request',
        'code, client_id, redirect_uri and code_verifier are required',
      );
    if (!VERIFIER.test(verifier))
      throw new OAuthError('invalid_grant', 'code_verifier is malformed');
    const hash = sha256(code);
    // Single use: the code is spent by the statement that reads it.
    const [row] = await this.db
      .update(oauthCodes)
      .set({ usedAt: sql`now()` })
      .where(
        and(
          eq(oauthCodes.codeHash, hash),
          isNull(oauthCodes.usedAt),
          gt(oauthCodes.expiresAt, sql`now()`),
        ),
      )
      .returning();
    if (!row) {
      // A code presented twice was likely stolen: the grant it made is cut (RFC 6749 4.1.2).
      const [spent] = await this.db
        .select({ grantId: oauthCodes.grantId, usedAt: oauthCodes.usedAt })
        .from(oauthCodes)
        .where(eq(oauthCodes.codeHash, hash));
      if (spent?.usedAt) await this.revokeGrant(spent.grantId);
      throw new OAuthError('invalid_grant', 'code is invalid or expired');
    }
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    if (
      row.clientId !== clientId ||
      row.redirectUri !== redirectUri ||
      !equal(challenge, row.codeChallenge)
    )
      throw new OAuthError('invalid_grant', 'code does not match the request');
    const resource = this.resourceOf(str('resource'));
    if (!resource || resource !== row.resource)
      throw new OAuthError('invalid_target', 'resource is not this MCP server');
    return this.issue(row.grantId, clientId);
  }

  private async refresh(str: (k: string) => string | undefined) {
    const token = str('refresh_token');
    const clientId = str('client_id');
    if (!token || !clientId)
      throw new OAuthError(
        'invalid_request',
        'refresh_token and client_id are required',
      );
    const hash = sha256(token);
    const [row] = await this.db
      .update(oauthRefreshTokens)
      .set({ usedAt: sql`now()` })
      .where(
        and(
          eq(oauthRefreshTokens.tokenHash, hash),
          isNull(oauthRefreshTokens.usedAt),
          gt(oauthRefreshTokens.expiresAt, sql`now()`),
        ),
      )
      .returning({ grantId: oauthRefreshTokens.grantId });
    if (!row) {
      // Rotation: a refresh token used twice means two holders. Cut the grant so neither keeps going.
      const [spent] = await this.db
        .select({
          grantId: oauthRefreshTokens.grantId,
          usedAt: oauthRefreshTokens.usedAt,
        })
        .from(oauthRefreshTokens)
        .where(eq(oauthRefreshTokens.tokenHash, hash));
      if (spent?.usedAt) await this.revokeGrant(spent.grantId);
      throw new OAuthError('invalid_grant', 'refresh_token is invalid');
    }
    const resource = this.resourceOf(str('resource'));
    if (!resource)
      throw new OAuthError('invalid_target', 'resource is not this MCP server');
    return this.issue(row.grantId, clientId);
  }

  /** A new access token and refresh token for a live grant of this client. */
  private async issue(grantId: string, clientId: string) {
    const [grant] = await this.db
      .update(oauthGrants)
      .set({ lastUsedAt: sql`now()` })
      .where(and(eq(oauthGrants.id, grantId), isNull(oauthGrants.revokedAt)))
      .returning();
    if (!grant || grant.clientId !== clientId)
      throw new OAuthError('invalid_grant', 'grant is revoked or not yours');
    const refresh = opaque('tkr_');
    await this.db.insert(oauthRefreshTokens).values({
      tenantId: grant.tenantId,
      grantId: grant.id,
      tokenHash: sha256(refresh),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_DAYS * DAY_MS),
    });
    const scopes = grant.scopes as AgentScope[];
    const access = await signSession(
      {
        tenantId: grant.tenantId,
        actorId: grant.actorId,
        kind: 'agent',
        agentScopes: scopes,
        grantId: grant.id,
      },
      this.secret,
      ACCESS_TOKEN_SECONDS,
    );
    return {
      access_token: access,
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_SECONDS,
      refresh_token: refresh,
      scope: scopes.join(' '),
    };
  }

  /** RFC 7009: a refresh token or an access token of a grant ends the whole grant. Unknown tokens are no error. */
  async revokeToken(token: string | undefined) {
    this.urls();
    if (!token) return;
    const [refresh] = await this.db
      .select({ grantId: oauthRefreshTokens.grantId })
      .from(oauthRefreshTokens)
      .where(eq(oauthRefreshTokens.tokenHash, sha256(token)));
    if (refresh) return this.revokeGrant(refresh.grantId);
    const session = await verifySession(token, this.secret);
    if (session?.kind === 'agent' && session.grantId)
      await this.revokeGrant(session.grantId, session.tenantId);
  }

  private async revokeGrant(grantId: string, tenantId?: string) {
    await this.db.transaction(async (tx) => {
      const [grant] = await tx
        .update(oauthGrants)
        .set({ revokedAt: sql`now()` })
        .where(
          and(
            eq(oauthGrants.id, grantId),
            isNull(oauthGrants.revokedAt),
            ...(tenantId ? [eq(oauthGrants.tenantId, tenantId)] : []),
          ),
        )
        .returning();
      if (!grant) return;
      await recordAudit(
        tx,
        { tenantId: grant.tenantId, actorId: grant.actorId, kind: 'agent' },
        'agent_app_revoke',
        {
          target: {
            type: 'oauth_grant',
            id: grant.id,
            label: grant.clientName,
          },
          details: { by: 'app' },
        },
      );
    });
  }

  /** The owner's list of connected apps (live grants only). */
  async list(s: PosSession) {
    OAuthService.ownerOnly(s);
    const rows = await this.db
      .select({
        id: oauthGrants.id,
        clientName: oauthGrants.clientName,
        clientHost: oauthGrants.clientHost,
        scopes: oauthGrants.scopes,
        createdAt: oauthGrants.createdAt,
        lastUsedAt: oauthGrants.lastUsedAt,
      })
      .from(oauthGrants)
      .where(
        and(
          eq(oauthGrants.tenantId, s.tenantId),
          isNull(oauthGrants.revokedAt),
        ),
      )
      .orderBy(desc(oauthGrants.createdAt))
      .limit(100);
    return {
      data: rows.map((r) => ({
        ...r,
        write: r.scopes.includes('pos.write'),
      })),
    };
  }

  /** The owner cuts an app off: its tokens stop at their next request. 404 for another store's grant. */
  async revokeByOwner(s: PosSession, id: string) {
    OAuthService.ownerOnly(s);
    const done = await this.db.transaction(async (tx) => {
      const [grant] = await tx
        .update(oauthGrants)
        .set({ revokedAt: sql`now()` })
        .where(
          and(
            eq(oauthGrants.id, id),
            eq(oauthGrants.tenantId, s.tenantId),
            isNull(oauthGrants.revokedAt),
          ),
        )
        .returning();
      if (!grant) return false;
      await recordAudit(tx, s, 'agent_app_revoke', {
        target: { type: 'oauth_grant', id: grant.id, label: grant.clientName },
        details: { by: 'owner' },
      });
      return true;
    });
    if (!done) throw new NotFoundException();
    return { revoked: true };
  }
}

function equal(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
