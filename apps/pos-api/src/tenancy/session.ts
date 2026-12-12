import { randomUUID } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';

// The ONLY place a POS session token is signed or verified (guard: test/guards.spec.ts).
// Owner sessions follow a UMKMall `/auth/me` check (UMK-1945); U4 issues cashier sessions after PIN sign-in.

const ISSUER = 'umkmall-pos';
const AUDIENCE = 'pos-api';

const ClaimsSchema = z.object({
  tid: z.string().uuid(), // tenant id — the only source of tenancy for a request
  sub: z.string().min(1), // actor: UMKMall user id (owner, agent) or POS staff id (cashier)
  kind: z.enum(['owner', 'cashier', 'agent', 'helper']),
  csid: z.string().uuid().optional(), // cashier session row (U4); the guard checks it is still live
  hsid: z.string().uuid().optional(), // helper handover row (UMK-2124); the guard checks it is still live
  scp: z.array(z.enum(['pos.read', 'pos.write'])).optional(), // agent scopes the owner consented to
  cid: z.string().max(100).optional(), // UMKMall's consent record behind an agent session
  gid: z.string().uuid().optional(), // agent: the OAuth grant behind an MCP client's token (plan 2026-12-13-001)
  auth_time: z.number().int().positive().optional(), // owner: when the owner signed in (never set by a refresh)
  nsh: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(), // owner: sha256 of the UMKMall native session id behind it
});

/** What an owner let UMKMall's agent do: read the store, and separately act on it (New Teman AI consent). */
export type AgentScope = 'pos.read' | 'pos.write';

export type PosSession = {
  tenantId: string;
  actorId: string;
  /**
   * `agent`: UMKMall's agent acting for the owner (UMK-1978); it reaches only `@AgentRoute()` routes.
   * `helper`: someone the owner handed the till to (UMK-2124); the actor is the owner (same shift), it reaches only
   * `@HelperRoute()` routes and may only sell.
   */
  kind: 'owner' | 'cashier' | 'agent' | 'helper';
  cashierSessionId?: string;
  /** Helper sessions only: the handover row (`pos.helper_sessions`) the guard checks per request. */
  helperSessionId?: string;
  /** Agent sessions only: the consented scopes (read is always there) and UMKMall's consent record id. */
  agentScopes?: readonly AgentScope[];
  /** Agent sessions only, set by the session guard: UMKMall consented to writing but the owner's "Mencatat" is off. */
  agentWriteOff?: boolean;
  consentRef?: string;
  /**
   * Agent sessions from an MCP client's OAuth token only (plan 2026-12-13-001): the grant (`pos.oauth_grants`) the
   * owner approved. The guard checks it on every request and takes the scopes from it.
   */
  grantId?: string;
  /**
   * Owner sessions only (UMK-2054): when the owner SIGNED IN (epoch seconds). Set by a sign-in, never by the
   * refresh of a session, so it says how long ago the owner last came through UMKMall's login. Read it with
   * `freshSignIn`.
   */
  signedInAt?: number;
  /**
   * Owner sessions from a WhatsApp sign-in or its refresh (UMK-2124): the sha256 of the UMKMall native session id the
   * session came from (never the id). "Serahkan ke pembantu" parks exactly that native session.
   */
  nativeSidHash?: string;
  /** When the token was signed (epoch seconds), read from the token; the owner's agent revocation compares it. */
  issuedAt?: number;
  /** Set by the session guard per request, never from the token (U4). Owners hold every permission. */
  permissions?: readonly string[];
};

/** Clocks of two pos-api instances may differ by this much: a sign-in this far ahead is still now. */
export const SIGN_IN_SKEW_SECONDS = 5;

/** How long after a sign-in an owner session counts as fresh (UMK-2054). */
export const FRESH_SIGN_IN_SECONDS = 5 * 60;

/**
 * True for an owner session whose sign-in is at most `FRESH_SIGN_IN_SECONDS` old: what resetting or unlocking the
 * owner's own PIN asks for. A refreshed session carries no sign-in time and is never fresh; nor is a sign-in time
 * more than `SIGN_IN_SKEW_SECONDS` in the future.
 */
export function freshSignIn(session: PosSession, now = Date.now()): boolean {
  if (session.kind !== 'owner' || session.signedInAt === undefined)
    return false;
  const age = Math.floor(now / 1000) - session.signedInAt;
  return age >= -SIGN_IN_SKEW_SECONDS && age <= FRESH_SIGN_IN_SECONDS;
}

export async function signSession(
  session: PosSession,
  secret: string,
  ttlSeconds = 15 * 60,
): Promise<string> {
  return new SignJWT({
    tid: session.tenantId,
    kind: session.kind,
    ...(session.cashierSessionId && { csid: session.cashierSessionId }),
    ...(session.helperSessionId && { hsid: session.helperSessionId }),
    ...(session.agentScopes && { scp: session.agentScopes }),
    ...(session.consentRef && { cid: session.consentRef }),
    ...(session.kind === 'agent' &&
      session.grantId && { gid: session.grantId }),
    ...(session.kind === 'owner' &&
      session.signedInAt !== undefined && { auth_time: session.signedInAt }),
    ...(session.kind === 'owner' &&
      session.nativeSidHash && { nsh: session.nativeSidHash }),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(session.actorId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(new TextEncoder().encode(secret));
}

/**
 * Returns the session, or null for any invalid, expired or foreign token. Never throws.
 */
export async function verifySession(
  token: string,
  secret: string,
): Promise<PosSession | null> {
  try {
    const { payload } = await jwtVerify(
      token,
      new TextEncoder().encode(secret),
      {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ['HS256'],
      },
    );
    const claims = ClaimsSchema.parse(payload);
    return {
      tenantId: claims.tid,
      actorId: claims.sub,
      kind: claims.kind,
      ...(claims.csid && { cashierSessionId: claims.csid }),
      ...(claims.kind === 'helper' &&
        claims.hsid && { helperSessionId: claims.hsid }),
      ...(claims.kind === 'owner' &&
        claims.auth_time !== undefined && { signedInAt: claims.auth_time }),
      ...(claims.kind === 'owner' &&
        claims.nsh && { nativeSidHash: claims.nsh }),
      ...(claims.kind === 'agent' && {
        issuedAt: payload.iat,
        agentScopes: claims.scp ?? ['pos.read'],
        ...(claims.cid && { consentRef: claims.cid }),
        ...(claims.gid && { grantId: claims.gid }),
      }),
    };
  } catch {
    return null;
  }
}

// Plan 2026-12-13-001: two more signed values of the OAuth flow, each with its own audience so that neither is ever
// accepted as a session (nor a session as either). Neither holds a tenant: they exist before the owner signs in.

const TICKET_AUDIENCE = 'pos-oauth-ticket';
const CLIENT_AUDIENCE = 'pos-oauth-client';

/** A validated authorization request, waiting for the owner's answer on the consent page. */
export type OAuthTicket = {
  clientId: string;
  clientName: string;
  /** The host shown to the owner: the client id's (a metadata URL) or the redirect's. */
  clientHost: string;
  clientUri?: string;
  redirectUri: string;
  state?: string;
  codeChallenge: string;
  resource: string;
  scopes: AgentScope[];
};

const TicketSchema = z.object({
  t: z.object({
    clientId: z.string().min(1).max(4000),
    clientName: z.string().min(1).max(100),
    clientHost: z.string().min(1).max(255),
    clientUri: z.string().max(2000).optional(),
    redirectUri: z.string().min(1).max(2000),
    state: z.string().max(1000).optional(),
    codeChallenge: z.string().min(43).max(128),
    resource: z.string().min(1).max(2000),
    scopes: z.array(z.enum(['pos.read', 'pos.write'])).min(1),
  }),
});

export async function signOAuthTicket(
  ticket: OAuthTicket,
  secret: string,
  ttlSeconds = 10 * 60,
): Promise<string> {
  return new SignJWT({ t: ticket })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setAudience(TICKET_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(new TextEncoder().encode(secret));
}

/** The ticket, or null for anything else (expired, foreign, a session). Never throws. */
export async function verifyOAuthTicket(
  token: string,
  secret: string,
): Promise<OAuthTicket | null> {
  try {
    const { payload } = await jwtVerify(
      token,
      new TextEncoder().encode(secret),
      { issuer: ISSUER, audience: TICKET_AUDIENCE, algorithms: ['HS256'] },
    );
    return TicketSchema.parse(payload).t;
  } catch {
    return null;
  }
}

/** A client registered by Dynamic Client Registration: stateless, its metadata signed into its id. */
export type RegisteredClient = { name: string; redirectUris: string[] };

const ClientSchema = z.object({
  n: z.string().min(1).max(100),
  r: z.array(z.string().min(1).max(2000)).min(1).max(10),
});

/** Prefix of a registered client's id, so it is never read as a metadata URL. */
export const REGISTERED_CLIENT_PREFIX = 'tcl_';

export async function signRegisteredClient(
  client: RegisteredClient,
  secret: string,
): Promise<string> {
  const jwt = await new SignJWT({ n: client.name, r: client.redirectUris })
    .setProtectedHeader({ alg: 'HS256' })
    // Two registrations are two clients, even with the same metadata in the same second.
    .setJti(randomUUID())
    .setIssuer(ISSUER)
    .setAudience(CLIENT_AUDIENCE)
    .setIssuedAt()
    .sign(new TextEncoder().encode(secret));
  return `${REGISTERED_CLIENT_PREFIX}${jwt}`;
}

export async function verifyRegisteredClient(
  clientId: string,
  secret: string,
): Promise<RegisteredClient | null> {
  if (!clientId.startsWith(REGISTERED_CLIENT_PREFIX)) return null;
  try {
    const { payload } = await jwtVerify(
      clientId.slice(REGISTERED_CLIENT_PREFIX.length),
      new TextEncoder().encode(secret),
      { issuer: ISSUER, audience: CLIENT_AUDIENCE, algorithms: ['HS256'] },
    );
    const c = ClientSchema.parse(payload);
    return { name: c.n, redirectUris: c.r };
  } catch {
    return null;
  }
}
