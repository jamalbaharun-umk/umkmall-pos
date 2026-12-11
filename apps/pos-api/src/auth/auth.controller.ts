import {
  Body,
  Controller,
  ForbiddenException,
  Headers,
  HttpCode,
  HttpException,
  Logger,
  NotFoundException,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { fieldError, validate } from '../common/validation';
import { Analytics } from '../analytics/analytics';
import { loadEnv } from '../config';
import type { Db } from '../db/db.module';
import { InjectDb } from '../db/db.module';
import { parkedSidRefused, SESSION_PARKED } from '../helper/helper.controller';
import { accounts, tenants } from '../db/schema';
import { cashMethodId } from '../sales/cash';
import { WindowLimiter } from '../agent/rate-limit';
import { agentAccessRefusal } from '../agent/usage';
import { addressKey } from '../staff/address-limits';
import { Public } from '../tenancy/decorators';
import type { AgentScope, PosSession } from '../tenancy/session';
import { signSession } from '../tenancy/session';
import { hashSecret } from '../staff/secrets';
import { Clerk } from './clerk';

const SESSION_TTL = 15 * 60;
/** Failed agent-key checks allowed per network address per minute (UMK-1978 review). */
export const AGENT_SESSIONS_PER_MINUTE = 30;
const UMKMALL_TIMEOUT_MS = 5_000;

const MeAnswer = z.object({
  success: z.literal(true),
  user: z.object({ id: z.string().uuid() }),
});
const DevBody = z.object({ userId: z.string().uuid() });
// A Clerk session token (a JWT): only the characters a JWT has.
const ClerkBody = z
  .object({
    token: z
      .string()
      .min(16)
      .max(8192)
      .regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/),
  })
  .strict();
// A JWT or any opaque token: no character that could end the cookie or add another one.
// New Teman AI consent: the scopes the owner granted and UMKMall's consent record. Read is always included.
const agentGrant = {
  scopes: z
    .array(z.enum(['pos.read', 'pos.write']))
    .max(2)
    .optional()
    .transform((s) => [...new Set<AgentScope>(['pos.read', ...(s ?? [])])]),
  consentRef: z
    .string()
    .regex(/^[A-Za-z0-9:._-]{1,100}$/)
    .optional(),
};
const DevAgentBody = z.object({ userId: z.string().uuid(), ...agentGrant });
const AgentBody = z
  .object({
    ...agentGrant,
    token: z
      .string()
      .min(16)
      .max(4096)
      .regex(/^[A-Za-z0-9._~+/-]+$/),
  })
  .strict();

/** Clerk sign-ins per network address (plan 2026-12-11-009): a token is cheap to check, a flood is not. */
export const SIGN_INS_PER_WINDOW = 30;
const SIGN_IN_WINDOW_SECONDS = 600;
const TOO_MANY = 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.';
const parse = validate;
const nowSeconds = () => Math.floor(Date.now() / 1000);
const digest = (s: string) => createHash('sha256').update(s).digest();
const isMissingUser = (e: unknown) =>
  (e as { cause?: { code?: string } }).cause?.code === '23503';

@Controller('auth')
export class AuthController {
  private readonly env = loadEnv();
  private readonly logger = new Logger(AuthController.name);
  private readonly agentKey = this.env.POS_AGENT_SERVICE_KEY
    ? digest(this.env.POS_AGENT_SERVICE_KEY)
    : null;
  private readonly agentLimit = new WindowLimiter(
    AGENT_SESSIONS_PER_MINUTE,
    60_000,
  );

  private readonly clerk = Clerk.fromEnv(this.env);
  private readonly signInLimit = new WindowLimiter(
    SIGN_INS_PER_WINDOW,
    SIGN_IN_WINDOW_SECONDS * 1000,
  );
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly analytics: Analytics,
  ) {}

  /**
   * The owner's sign-in through Clerk (plan 2026-12-11-009): pos-web sends the Clerk session token it just got. A
   * Clerk user seen for the first time gets an account and a store. The POS session is stamped as a sign-in at the
   * time Clerk last checked the person (`iat - fva[0]`), so `freshSignIn` keeps its meaning. A Clerk session parked by
   * a handover (UMK-2124) is refused: the browser that was handed over still holds it.
   */
  @Public()
  @Post('clerk/sign-in')
  @HttpCode(200)
  async clerkSignIn(
    @Req() req: Request,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { token } = parse(ClerkBody, body);
    this.limit(this.signInLimit, req, res);
    const identity = await this.clerkIdentity(token);
    await this.refuseParked(identity.sessionId);
    const accountId = await this.accountOfClerkUser(identity.userId);
    const tenantId = await this.findOrCreateTenant(this.db, accountId);
    const checkedAt =
      identity.factorAgeMinutes === null
        ? undefined
        : Math.min(nowSeconds(), identity.issuedAt) -
          identity.factorAgeMinutes * 60;
    return this.issue({
      tenantId,
      actorId: accountId,
      kind: 'owner',
      ...(checkedAt !== undefined &&
        checkedAt > 0 && { signedInAt: checkedAt }),
      nativeSidHash: hashSecret(identity.sessionId),
    });
  }

  /**
   * The owner refresh for a Clerk sign-in: a current Clerk session token (Clerk renews it in the browser) for a new
   * 15-minute session. Never a sign-in (UMK-2054) and never a new store: an unknown Clerk user is refused.
   */
  @Public()
  @Post('clerk/refresh')
  @HttpCode(200)
  async clerkRefresh(@Body() body: unknown) {
    const { token } = parse(ClerkBody, body);
    const identity = await this.clerkIdentity(token);
    await this.refuseParked(identity.sessionId);
    const [account] = await this.db
      .select({ id: accounts.id, tenantId: tenants.id })
      .from(accounts)
      .innerJoin(tenants, eq(tenants.userId, accounts.id))
      .where(eq(accounts.clerkUserId, identity.userId));
    if (!account) throw new UnauthorizedException();
    return this.issue({
      tenantId: account.tenantId,
      actorId: account.id,
      kind: 'owner',
      nativeSidHash: hashSecret(identity.sessionId),
    });
  }

  /**
   * Ends the Clerk session a token names (Keluar, Masuk lagi, a cashier's PIN sign-in on the owner's browser). An
   * expired token is accepted, its signature never skipped: the page may send the last token it had. A token that
   * does not check out ends nothing and answers 204 like an ended session.
   */
  @Public()
  @Post('clerk/sign-out')
  @HttpCode(204)
  async clerkSignOut(@Body() body: unknown): Promise<void> {
    const clerk = this.clerkOrNotFound();
    const { token } = parse(ClerkBody, body);
    const checked = await clerk.check(token, true);
    if (!checked.ok) {
      if (checked.reason === 'unavailable') throw this.clerkUnavailable();
      return;
    }
    if (!(await clerk.revokeSession(checked.identity.sessionId)))
      throw this.clerkUnavailable();
  }

  private clerkOrNotFound(): Clerk {
    if (!this.clerk) throw new NotFoundException();
    return this.clerk;
  }

  private async clerkIdentity(token: string) {
    const checked = await this.clerkOrNotFound().check(token);
    if (checked.ok) return checked.identity;
    if (checked.reason === 'unavailable') throw this.clerkUnavailable();
    throw new UnauthorizedException();
  }

  private async refuseParked(sessionId: string): Promise<void> {
    if (await parkedSidRefused(this.db, sessionId))
      throw new ForbiddenException({
        message:
          'Sesi pemilik sedang diparkir. Kembali ke pemilik dengan PIN, atau keluar lalu masuk lagi.',
        code: SESSION_PARKED,
      });
  }

  private clerkUnavailable(): HttpException {
    return new ServiceUnavailableException({
      message:
        'Layanan masuk sedang tidak bisa dihubungi. Coba lagi beberapa saat lagi.',
      code: 'clerk_unavailable',
    });
  }

  /** The account of a Clerk user, made the first time that user signs in. */
  private async accountOfClerkUser(clerkUserId: string): Promise<string> {
    const [created] = await this.db
      .insert(accounts)
      .values({ clerkUserId })
      .onConflictDoNothing({ target: accounts.clerkUserId })
      .returning({ id: accounts.id });
    if (created) return created.id;
    const [found] = await this.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.clerkUserId, clerkUserId));
    return found.id;
  }

  private limit(limiter: WindowLimiter, req: Request, res: Response): void {
    if (limiter.hit(addressKey(req.ip ?? 'unknown'))) return;
    res.setHeader('retry-after', String(SIGN_IN_WINDOW_SECONDS));
    throw new HttpException(
      {
        message: TOO_MANY,
        code: 'too_many_attempts',
        retryAfterSeconds: SIGN_IN_WINDOW_SECONDS,
      },
      429,
    );
  }

  /** Local work without Clerk: signs in as a stub user id. Only in development or test. */
  @Public()
  @Post('dev/sign-in')
  @HttpCode(200)
  async devSignIn(@Body() body: unknown) {
    // Fails closed: only an explicit development or test environment has it (an unset NODE_ENV does not).
    if (!['development', 'test'].includes(process.env.NODE_ENV ?? ''))
      throw new NotFoundException();
    const { userId } = parse(DevBody, body);
    try {
      const tenantId = await this.findOrCreateTenant(this.db, userId, true);
      // Always a sign-in (this route refreshes nothing), so local work can reset the owner's PIN too.
      return this.issue({
        tenantId,
        actorId: userId,
        kind: 'owner',
        signedInAt: nowSeconds(),
      });
    } catch (error) {
      // 23503: no such public.users row
      if (isMissingUser(error))
        throw fieldError('userId', 'Pengguna tidak ditemukan');
      throw error;
    }
  }

  /**
   * UMKMall's agent acting for a signed-in owner (UMK-1978) → 15-minute agent session for that owner's store. The
   * owner's UMKMall access token goes to `/api/auth/me` as the `auth_token` cookie, the cookie that route reads. Only
   * UMKMall's agent backend may hold that token: it is the owner's full UMKMall credential. Never logged.
   */
  @Public()
  @Post('agent/session')
  @HttpCode(200)
  async agentSession(
    @Headers('x-pos-agent-key') key: string | undefined,
    @Req() req: Request,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!this.agentKey) throw new NotFoundException();
    // Server to server only: the scopes and consent below are the caller's word, so only UMKMall's agent backend,
    // holding its own key, may ask (the owner's token alone does not open an agent session). Only FAILED key checks
    // are counted, per network address: UMKMall's backend (one address, a valid key) is never limited here.
    if (!key || !timingSafeEqual(digest(key), this.agentKey)) {
      if (!this.agentLimit.hit(req.ip ?? 'unknown'))
        throw new HttpException(
          {
            message: 'Terlalu banyak permintaan sesi agent, coba lagi sebentar',
          },
          429,
        );
      throw new UnauthorizedException({ message: 'Kunci layanan tidak valid' });
    }
    const { token, scopes, consentRef } = parse(AgentBody, body);
    const { userId, setCookies, unavailable } = await this.askUmkmall(
      `auth_token=${token}`,
    );
    // /auth/me can re-sign the access token and mint the session's refresh secret ONCE (UMKMall
    // session.controller adoptWebRefreshSecret); dropping that cookie would sign the owner's browser out later.
    // So it goes back to the caller unchanged, like the owner sign-in, and UMKMall's agent backend must pass it
    // on to the owner's browser (docs/agent-integration.md).
    if (setCookies.length > 0) res.setHeader('set-cookie', setCookies);
    if (unavailable) throw new ServiceUnavailableException();
    if (!userId) throw new UnauthorizedException();
    const tenantId = await this.tenantOfUmkmallUser(userId);
    await this.assertAgentEnabled(tenantId);
    return this.issue({
      tenantId,
      actorId: userId,
      kind: 'agent',
      agentScopes: scopes,
      ...(consentRef && { consentRef }),
    });
  }

  /** The agent session for local work and tests (no UMKMall). Refused in production. */
  @Public()
  @Post('dev/agent-session')
  @HttpCode(200)
  async devAgentSession(@Body() body: unknown) {
    // Fails closed: only an explicit development or test environment has it (an unset NODE_ENV does not).
    if (!['development', 'test'].includes(process.env.NODE_ENV ?? ''))
      throw new NotFoundException();
    const { userId, scopes, consentRef } = parse(DevAgentBody, body);
    try {
      const tenantId = await this.findOrCreateTenant(this.db, userId, true);
      await this.assertAgentEnabled(tenantId);
      return this.issue({
        tenantId,
        actorId: userId,
        kind: 'agent',
        agentScopes: scopes,
        ...(consentRef && { consentRef }),
      });
    } catch (error) {
      if (isMissingUser(error))
        throw fieldError('userId', 'Pengguna tidak ditemukan');
      throw error;
    }
  }

  /**
   * Asks UMKMall's `/api/auth/me` with the given Cookie header (5 s). 401 or a bad body → no user; another status →
   * `unavailable`; an unreachable UMKMall or a timeout → 503 at once. The Set-Cookie lines come back for a caller
   * that relays them, whatever the status.
   */
  private async askUmkmall(cookie: string): Promise<{
    userId: string | null;
    setCookies: string[];
    unavailable: boolean;
  }> {
    let me: globalThis.Response;
    try {
      me = await fetch(
        `${this.env.UMKMALL_WEB_URL.replace(/\/$/, '')}/api/auth/me`,
        {
          headers: { cookie, accept: 'application/json' },
          redirect: 'manual',
          signal: AbortSignal.timeout(UMKMALL_TIMEOUT_MS),
        },
      );
    } catch (error) {
      this.logger.warn(
        `UMKMall /auth/me unreachable: ${(error as Error).name}`,
      );
      throw new ServiceUnavailableException();
    }
    const setCookies = me.headers.getSetCookie();
    if (me.status === 401)
      return { userId: null, setCookies, unavailable: false };
    if (me.status !== 200) {
      this.logger.warn(`UMKMall /auth/me answered ${me.status}`);
      return { userId: null, setCookies, unavailable: true };
    }
    const answer = MeAnswer.safeParse(await me.json().catch(() => null));
    return {
      userId: answer.success ? answer.data.user.id : null,
      setCookies,
      unavailable: false,
    };
  }

  /** 403 while the owner has UMKMall's agent turned off (POST /agent/access/revoke), until they turn it on. */
  private async assertAgentEnabled(tenantId: string): Promise<void> {
    const refusal = await agentAccessRefusal(this.db, tenantId);
    if (refusal) throw new ForbiddenException({ message: refusal });
  }

  private tenantOfUmkmallUser(userId: string): Promise<string> {
    return this.findOrCreateTenant(this.db, userId, true).catch(
      (error: unknown) => {
        // A UMKMall account with no users row in this database: refuse cleanly instead of a 500.
        if (isMissingUser(error))
          throw new UnauthorizedException({
            message: 'Akun UMKMall tidak ditemukan',
          });
        throw error;
      },
    );
  }

  /**
   * The owner's store, created on first sign-in together with its "Tunai" method (UMK-2120), so the cash method
   * and the "Kelengkapan toko" step for it are there from the start. Idempotent: an existing store without Tunai
   * (created before this) gets it at the owner's next sign-in.
   */
  private async findOrCreateTenant(
    db: Db,
    userId: string,
    umkmall = false,
  ): Promise<string> {
    const { tenantId, isNew } = await db.transaction(async (tx) => {
      // A UMKMall user's account has the UMKMall id as its own (plan 2026-12-11-009); its FK to public.users still
      // refuses an id UMKMall does not have (23503, UMK-2084).
      if (umkmall)
        await tx
          .insert(accounts)
          .values({ id: userId, umkmallUserId: userId })
          .onConflictDoNothing();
      const [created] = await tx
        .insert(tenants)
        .values({ userId })
        .onConflictDoNothing({ target: tenants.userId })
        .returning({ id: tenants.id });
      const tenantId =
        created?.id ??
        (
          await tx
            .select({ id: tenants.id })
            .from(tenants)
            .where(eq(tenants.userId, userId))
        )[0].id;
      await cashMethodId(tx, tenantId);
      return { tenantId, isNew: !!created };
    });
    // UMK-1960: after the commit, by the one sign-in whose insert made the store.
    if (isNew) this.analytics.storeCreated(tenantId);
    return tenantId;
  }

  private async issue(session: PosSession) {
    return {
      sessionToken: await signSession(
        session,
        this.env.POS_SESSION_SECRET,
        SESSION_TTL,
      ),
      expiresIn: SESSION_TTL,
      tenant: { id: session.tenantId },
    };
  }
}
