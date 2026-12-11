import { createServerFn } from '@tanstack/react-start'
import { getRequestHeader, getRequestIP } from '@tanstack/react-start/server'
import { clerkPublishableKey, clerkTokenOf } from '@/lib/clerk'
import { buildForwardedFor } from '@/lib/pairing'
import { posApiUrl, storeClerkSession, takeLandingPath } from '@/lib/session.server'

// Owner sign-in through Clerk (plan 2026-12-11-009). The browser signs in at Clerk and sends its session token here;
// pos-api checks it and answers the POS session, which stays in the httpOnly cookie.

export type ClerkFailure = { ok: false; status: number; code?: string; error?: string }

/** Clerk's publishable key where Clerk sign-in is on, else null (the sign-in page then says owner sign-in is not set up). */
export const getClerkKey = createServerFn().handler(async (): Promise<string | null> => clerkPublishableKey() ?? null)

/** pos-api limits sign-ins per network address: it must see the owner's, not this relay's (as device pairing). */
function deviceHeaders(): Record<string, string> {
  const forwarded = buildForwardedFor(getRequestHeader('x-forwarded-for'), getRequestIP() ?? undefined)
  return forwarded ? { 'x-forwarded-for': forwarded } : {}
}

/** On success the session is stored and the answer names where to go: Keamanan after "Masuk lagi", else the home. */
export const signInWithClerk = createServerFn({ method: 'POST' })
  .validator((d: { token: string }) => d)
  .handler(async ({ data }): Promise<{ ok: true; landing: string } | ClerkFailure> => {
    const token = clerkTokenOf(data.token)
    if (!token || !clerkPublishableKey()) return { ok: false, status: 422 }
    const res = await fetch(`${posApiUrl()}/auth/clerk/sign-in`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...deviceHeaders() },
      body: JSON.stringify({ token }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null)
    if (!res) return { ok: false, status: 0 }
    if (!res.ok) {
      const b = (await res.json().catch(() => ({}))) as Record<string, unknown>
      return {
        ok: false,
        status: res.status,
        ...(typeof b.code === 'string' && { code: b.code }),
        ...(typeof b.message === 'string' && { error: b.message }),
      }
    }
    storeClerkSession(await res.json())
    return { ok: true, landing: takeLandingPath() }
  })
