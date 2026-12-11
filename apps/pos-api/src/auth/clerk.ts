import { Logger } from '@nestjs/common';
import { verifyToken } from '@clerk/backend';
import type { Env } from '../config';

/**
 * Clerk, the owner's social sign-in (plan 2026-12-11-009). The one file besides `config.ts` that reads the Clerk keys
 * (guard test). It checks a Clerk session token and ends a Clerk session; it never stores a token. Never log a token:
 * only Clerk's reason code or status.
 */

/** What a checked Clerk session token says. */
export type ClerkIdentity = {
  /** Clerk's user id (`sub`). */
  userId: string;
  /** Clerk's session id (`sid`). */
  sessionId: string;
  /** When the token was issued, in seconds. */
  issuedAt: number;
  /** Minutes since the person last proved their first factor (`fva[0]`); null when Clerk did not say. */
  factorAgeMinutes: number | null;
};

/** `invalid`: not a token of this Clerk instance for this app, or expired. `unavailable`: Clerk's keys did not load. */
export type ClerkCheck =
  | { ok: true; identity: ClerkIdentity }
  | { ok: false; reason: 'invalid' | 'unavailable' };

const DEFAULT_API_URL = 'https://api.clerk.com';
const TIMEOUT_MS = 10_000;
const UNAVAILABLE_REASONS = new Set([
  'jwk-remote-failed-to-load',
  'jwk-failed-to-resolve',
  'secret-key-invalid',
]);
/** A sign-out accepts a token this old (signature still checked): the page may be closed long after its last token. */
const SIGN_OUT_SKEW_MS = 30 * 24 * 60 * 60 * 1000;
const CLERK_ID = /^[A-Za-z0-9_]{1,64}$/;

/** True where owners sign in through Clerk (`CLERK_SECRET_KEY` set). */
export const clerkEnabled = (env: Env): boolean => !!env.CLERK_SECRET_KEY;

export class Clerk {
  private readonly logger = new Logger(Clerk.name);
  private readonly apiUrl: string;

  private constructor(
    private readonly secretKey: string,
    private readonly jwtKey: string | undefined,
    private readonly authorizedParties: string[],
    apiUrl: string | undefined,
  ) {
    this.apiUrl = (apiUrl ?? DEFAULT_API_URL).replace(/\/$/, '');
  }

  /** Clerk when `CLERK_SECRET_KEY` is set, else null (the Clerk routes then answer 404). */
  static fromEnv(env: Env): Clerk | null {
    if (!env.CLERK_SECRET_KEY) return null;
    return new Clerk(
      env.CLERK_SECRET_KEY,
      env.CLERK_JWT_KEY,
      env.CLERK_AUTHORIZED_PARTIES,
      env.CLERK_API_URL,
    );
  }

  /** Checks a session token: signature, expiry, `azp`. `allowExpired` is for a sign-out only. */
  async check(token: string, allowExpired = false): Promise<ClerkCheck> {
    let claims: Record<string, unknown>;
    try {
      claims = await verifyToken(token, {
        secretKey: this.secretKey,
        ...(this.jwtKey && { jwtKey: this.jwtKey }),
        apiUrl: this.apiUrl,
        ...(this.authorizedParties.length > 0 && {
          authorizedParties: this.authorizedParties,
        }),
        ...(allowExpired && { clockSkewInMs: SIGN_OUT_SKEW_MS }),
      });
    } catch (error) {
      // Clerk throws its TokenVerificationError, whose `reason` names the failure (never the token).
      const { reason } = error as { reason?: unknown };
      if (typeof reason === 'string' && UNAVAILABLE_REASONS.has(reason)) {
        this.logger.warn(`Clerk token check unavailable: ${reason}`);
        return { ok: false, reason: 'unavailable' };
      }
      return { ok: false, reason: 'invalid' };
    }
    const { sub, sid, iat, fva } = claims;
    if (
      typeof sub !== 'string' ||
      !CLERK_ID.test(sub) ||
      typeof sid !== 'string' ||
      !CLERK_ID.test(sid) ||
      typeof iat !== 'number'
    )
      return { ok: false, reason: 'invalid' };
    const first = Array.isArray(fva) ? (fva[0] as unknown) : undefined;
    return {
      ok: true,
      identity: {
        userId: sub,
        sessionId: sid,
        issuedAt: iat,
        factorAgeMinutes:
          typeof first === 'number' && Number.isInteger(first) && first >= 0
            ? first
            : null,
      },
    };
  }

  /** Ends a Clerk session. True when Clerk ended it now or it had already ended; false when Clerk did not answer. */
  async revokeSession(sessionId: string): Promise<boolean> {
    if (!CLERK_ID.test(sessionId)) return false;
    try {
      const res = await fetch(
        `${this.apiUrl}/v1/sessions/${sessionId}/revoke`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${this.secretKey}`,
            accept: 'application/json',
          },
          redirect: 'manual',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      // 400/404: the session already ended or is unknown to Clerk; nothing left to end.
      if (res.ok || res.status === 400 || res.status === 404) return true;
      this.logger.warn(`Clerk session revoke answered ${res.status}`);
      return false;
    } catch (error) {
      this.logger.warn(`Clerk unreachable: ${(error as Error).name}`);
      return false;
    }
  }
}
