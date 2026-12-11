// Owner sign-in through Clerk (plan 2026-12-11-009): pure helpers, kept apart from the server-only cookie code so they
// can be unit tested. pos-api checks every Clerk token; nothing here trusts one.

/** Clerk keeps the current session token of this app's domain in this cookie (refreshed by Clerk in the browser). */
export const CLERK_SESSION_COOKIE = '__session'

const PUBLISHABLE_KEY = /^pk_(test|live)_[A-Za-z0-9+/=_-]{10,200}$/
const JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/

/** The Clerk publishable key where Clerk sign-in is on (`CLERK_PUBLISHABLE_KEY`), else undefined. */
export function clerkPublishableKey(env: Record<string, string | undefined> = process.env): string | undefined {
  const key = env.CLERK_PUBLISHABLE_KEY?.trim()
  return key && PUBLISHABLE_KEY.test(key) ? key : undefined
}

/** A value shaped like a Clerk session token (a JWT), else undefined. */
export function clerkTokenOf(raw: string | undefined): string | undefined {
  return raw && raw.length <= 8192 && JWT.test(raw) ? raw : undefined
}

/** The Clerk session id inside a token, read without verifying (pos-api verifies): only to name the session to park. */
export function clerkSessionIdOf(token: string | undefined): string | undefined {
  if (!clerkTokenOf(token)) return undefined
  try {
    const { sid } = JSON.parse(Buffer.from(token!.split('.')[1] ?? '', 'base64url').toString()) as { sid?: unknown }
    return typeof sid === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(sid) ? sid : undefined
  } catch {
    return undefined
  }
}
