import { deleteCookie, getCookie, getRequestHeader, setCookie } from '@tanstack/react-start/server'
import { CLERK_SESSION_COOKIE, clerkPublishableKey, clerkSessionIdOf, clerkTokenOf } from './clerk'
import { landingPath, sessionKind, type ReturnKey } from './sign-in'

// The POS session lives only in this httpOnly cookie; the browser never sees the token in JS or a URL.
const COOKIE = 'pos_session'

export function posApiUrl(): string {
  const url = process.env.POS_API_URL
  if (!url) throw new Error('POS_API_URL is not set')
  return url.replace(/\/$/, '')
}

export function getSessionToken(): string | undefined {
  return getCookie(COOKIE)
}

export function setSessionToken(token: string, maxAgeSeconds: number): void {
  setCookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: maxAgeSeconds,
  })
}

export function clearSessionToken(): void {
  deleteCookie(COOKIE, { path: '/' })
  deleteCookie(LAST_ME, { path: '/' })
  deleteCookie(NATIVE, { path: '/' })
}

// The UMKMall native session cookie of the WhatsApp sign-in, removed in plan 2026-12-11-009: still dropped on sign-out
// so a browser that signed in before keeps no copy.
const NATIVE = 'pos_umkmall'

// The last answer of /tenant/me, so the shell can still render (with a banner) while pos-api is
// unreachable. Display only: every action is still authorised by pos-api.
const LAST_ME = 'pos_me'

export function rememberMe(me: unknown, maxAgeSeconds = 7 * 24 * 60 * 60): void {
  setCookie(LAST_ME, JSON.stringify(me), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: maxAgeSeconds,
  })
}

/** UMK-2124: drops the last /tenant/me, so a session swap never renders the previous actor's shell from it. */
export function forgetMe(): void {
  deleteCookie(LAST_ME, { path: '/' })
}

export function lastMe<T>(): T | null {
  try {
    const raw = getCookie(LAST_ME)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

const OWNER_COOKIE_SECONDS = 7 * 24 * 60 * 60

type SessionAnswer = { sessionToken: string; expiresIn: number }

/** Stores a session pos-api answered. */
export function storeSession({ sessionToken, expiresIn }: SessionAnswer): void {
  // An owner token lapses in minutes; its cookie outlives it so api() knows to refresh on the first 401.
  setSessionToken(sessionToken, sessionKind(sessionToken) === 'owner' ? OWNER_COOKIE_SECONDS : expiresIn)
}

/**
 * POSTs to a pos-api auth route and stores the session it answers. Returns the new token, or the refusal's HTTP
 * status (0 when pos-api could not be reached), so callers can tell "signed out" (401) from "try again" (503/0).
 */
export async function startSession(path: string, body: unknown, headers: Record<string, string> = {}): Promise<string | number> {
  const res = await fetch(`${posApiUrl()}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null)
  if (!res) return 0
  if (!res.ok) return res.status
  const answer = (await res.json()) as SessionAnswer
  storeSession(answer)
  return answer.sessionToken
}

/** UMK-2124: the owner's Clerk session id on this device, which "Serahkan ke pembantu" asks pos-api to park. */
export function nativeSid(): string | undefined {
  return clerkSessionIdOf(clerkSessionToken())
}

/** Clerk's current session token on this domain (plan 2026-12-11-009), when Clerk sign-in is on. */
export function clerkSessionToken(): string | undefined {
  return clerkPublishableKey() ? clerkTokenOf(getCookie(CLERK_SESSION_COOKIE)) : undefined
}

// Set when the POS ends the owner's Clerk session, so the sign-in page also signs Clerk out in the browser.
const CLERK_OUT = 'pos_clerk_keluar'

/** Ends the Clerk session of this browser at Clerk (best effort) and marks it for the sign-in page to sign out. */
async function endClerkSession(): Promise<void> {
  const token = clerkSessionToken()
  if (!clerkPublishableKey()) return
  if (token)
    await fetch(`${posApiUrl()}/auth/clerk/sign-out`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null)
  setCookie(CLERK_OUT, '1', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 10 * 60,
  })
}

/** True once after the POS ended the owner's Clerk session: the sign-in page signs Clerk out in the browser too. */
export function takeClerkSignOut(): boolean {
  const out = getCookie(CLERK_OUT) !== undefined
  if (out) deleteCookie(CLERK_OUT, { path: '/' })
  return out
}

/** Stores an owner session from a Clerk sign-in; the last /tenant/me of whoever signed in before goes. */
export function storeClerkSession(answer: SessionAnswer): void {
  deleteCookie(NATIVE, { path: '/' })
  deleteCookie(CLERK_OUT, { path: '/' })
  forgetMe()
  storeSession(answer)
}

/**
 * The owner refresh (plan 2026-12-11-009): Clerk's current session token → a new 15-minute owner session, never a
 * sign-in (UMK-2054). Clerk renews the token in the browser; an expired one is refused and the owner lands on the
 * sign-in page, where Clerk renews it and the sign-in goes on without a click. 401 without a call when there is none.
 */
export async function refreshOwner(): Promise<string | number> {
  const clerk = clerkSessionToken()
  return clerk ? startSession('/auth/clerk/refresh', { token: clerk }) : 401
}

/**
 * Signs the owner out of the POS: ends the Clerk session (best effort) and drops every session cookie.
 */
export async function endOwnerSession(): Promise<void> {
  // A cashier's session row ends at pos-api too, so a copy of the token stops working now (security audit 2026-12-04).
  const token = getSessionToken()
  if (token && sessionKind(token) === 'cashier')
    await fetch(`${posApiUrl()}/auth/pin/sign-out`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null)
  await endClerkSession()
  clearSessionToken()
}

/**
 * A till sign-in (cashier PIN) on this browser. The owner who may have signed in here before loses their POS session
 * with it: their Clerk session is ended (best effort) and its cookie and the last /tenant/me are dropped,
 * so nobody at the till can turn the cashier's browser back into an owner session (security audit 2026-12-04).
 */
export async function storeTillSession(sessionToken: string, expiresIn: number): Promise<void> {
  await endClerkSession()
  deleteCookie(NATIVE, { path: '/' })
  deleteCookie(LAST_ME, { path: '/' })
  setSessionToken(sessionToken, expiresIn)
}

// Set by /masuk/ulang (UMK-2054): the next sign-in lands on the page that asked for it. Holds a key of RETURN_PATHS.
const RETURN_TO = 'pos_kembali'

export function setReturnTo(key: ReturnKey): void {
  setCookie(RETURN_TO, key, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 5 * 60,
  })
}

/** Where the sign-in that just succeeded lands; the cookie is used once. */
export function takeLandingPath(): string {
  const key = getCookie(RETURN_TO)
  if (key !== undefined) deleteCookie(RETURN_TO, { path: '/' })
  return landingPath(key)
}

/**
 * A state-changing form POST made by a page of the POS itself, not by another site (UMK-2054: `/masuk/ulang` ends the
 * owner's sessions and sets the landing cookie). `Sec-Fetch-Site` decides when the browser sends it (every current one
 * does): only `same-origin` passes, also `same-site` (another umkmall.id host) fails. Without it, the `Origin` must be
 * the POS's own: POS_WEB_URL's origin, or, where that is not set (local work), this request's host. No header fails.
 */
export function isSameOriginPost(h: {
  secFetchSite?: string
  origin?: string
  host?: string
  posWebUrl?: string
}): boolean {
  if (h.secFetchSite !== undefined) return h.secFetchSite === 'same-origin'
  if (!h.origin || h.origin === 'null') return false
  let origin: string
  try {
    origin = new URL(h.origin).origin
  } catch {
    return false
  }
  if (h.posWebUrl) return origin === new URL(h.posWebUrl).origin
  return h.host !== undefined && (origin === `https://${h.host}` || origin === `http://${h.host}`)
}

/** `isSameOriginPost` for the request being served. */
export const sameOriginRequest = () =>
  isSameOriginPost({
    secFetchSite: getRequestHeader('sec-fetch-site'),
    origin: getRequestHeader('origin'),
    host: getRequestHeader('host'),
    posWebUrl: process.env.POS_WEB_URL,
  })

// Plan 2026-12-13-001: the pending "connect an AI app" request (pos-api's signed ticket, 10 minutes) waits here while
// the owner signs in, so the consent page finds it again after Google sends them back.
const CONNECT_TICKET = 'pos_hubungkan'

export function keepConnectTicket(ticket: string): void {
  setCookie(CONNECT_TICKET, ticket, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 10 * 60,
  })
}

export function connectTicket(): string | undefined {
  return getCookie(CONNECT_TICKET)
}

export function dropConnectTicket(): void {
  deleteCookie(CONNECT_TICKET, { path: '/' })
}
