import { redirect } from '@tanstack/react-router'
import { setResponseStatus } from '@tanstack/react-start/server'
import { clearSessionToken, getSessionToken, posApiUrl, refreshOwner, setReturnTo } from './session.server'
import { sessionKind } from './sign-in'

export const UMKMALL_DOWN = 'Layanan login UMKMall sedang tidak bisa dihubungi, coba lagi'
export const API_DOWN = 'Tidak bisa terhubung ke server kasir. Periksa koneksi lalu coba lagi.'

/** An answer that takes longer is "no answer" (UMK-2051), same as an unreachable server: the screen shows its retry. */
export const API_TIMEOUT_MS = 15_000
/**
 * pos-api's own call to payment-api has `PAYMENT_API_TIMEOUT_MS` (default 5 s) and one request can make two of
 * them (switch to cash: close the bill, then charge), so the wait here must outlast them or
 * a slow but healthy answer is read as "no answer" and the action is repeated (UMK-2053).
 */
export const PAYMENT_CALLS_PER_REQUEST = 2
export const TIMEOUT_MARGIN_MS = 3_000
/** `POS_API_TIMEOUT_MS` (a positive number) overrides it, for tests and slow links. Else 15 s, or more when this process knows a longer `PAYMENT_API_TIMEOUT_MS`. */
export function timeoutMs(env: Record<string, string | undefined> = process.env): number {
  const own = Number(env.POS_API_TIMEOUT_MS)
  if (Number.isFinite(own) && own > 0) return own
  const pay = Number(env.PAYMENT_API_TIMEOUT_MS)
  const floor = Number.isFinite(pay) && pay > 0 ? pay * PAYMENT_CALLS_PER_REQUEST + TIMEOUT_MARGIN_MS : 0
  return Math.max(API_TIMEOUT_MS, floor)
}

/**
 * Server-side pos-api client for server functions and loaders. Sends the session cookie as a bearer.
 * On a 401: a cashier session cannot refresh, so it is cleared and sent to `/kasir/masuk` (PIN sign-in); an owner
 * session refreshes once through UMKMall's native session (UMK-2065) and retries. A refused refresh (401: signed out,
 * session revoked, account being deleted) clears the cookies and redirects to the sign-in page; UMKMall being
 * unreachable (503, or pos-api down) keeps the session and throws a retryable message instead of signing out.
 * Other statuses are returned for the caller to handle.
 */
export async function api(path: string, init: RequestInit = {}, opts: { timeoutMs?: number } = {}): Promise<Response> {
  const token = getSessionToken()
  if (!token) throw redirect({ to: '/' })
  const res = await send(path, init, token, opts.timeoutMs)
  if (res.status !== 401) return pageStatus(res, init)

  if (sessionKind(token) === 'cashier') {
    clearSessionToken()
    throw redirect({ to: '/kasir/masuk', search: { berakhir: 1 } })
  }
  // Only an owner session refreshes. UMK-2124: a helper session never does (its 401 means the handover ended or ran
  // out; the owner's parked native session stays refused by pos-api, so the owner signs in again by WhatsApp), and a
  // cookie that is no POS token at all is signed out, never turned into the owner by a stored native session.
  if (sessionKind(token) !== 'owner') {
    clearSessionToken()
    throw redirect({ to: '/' })
  }
  const fresh = await refreshOwner()
  if (typeof fresh === 'string') return pageStatus(await send(path, init, fresh, opts.timeoutMs), init)
  if (fresh === 0 || fresh >= 500) {
    trySetStatus(503)
    throw new Error(UMKMALL_DOWN)
  }
  // UMK-2124: 403 is the refresh's `session_parked` (a handover parked this native session and the PIN never ended
  // it): after the WhatsApp sign-in the owner lands where a lost helper device's handover is ended.
  if (fresh === 403) setReturnTo('pembantu')
  clearSessionToken()
  throw redirect({ to: '/' })
}

/**
 * The router answers every failed page load with HTTP 500. A read that pos-api refused (403, 404) or an unreachable
 * upstream (503) sets the real status on the request, which Start applies to the page response (the page text
 * stays the Indonesian error state). Mutations keep their own status handling, so only GET reads set it.
 */
function pageStatus(res: Response, init: RequestInit): Response {
  if ((init.method ?? 'GET') === 'GET' && (res.status === 403 || res.status === 404)) trySetStatus(res.status)
  return res
}

/** Sets the page status when there is a request to set it on (no-op in tests or outside a request). */
export function trySetStatus(status: number): void {
  try {
    setResponseStatus(status)
  } catch {
    // not inside a Start request
  }
}

function send(path: string, init: RequestInit, token: string, waitMs?: number): Promise<Response> {
  const headers = new Headers(init.headers)
  headers.set('authorization', `Bearer ${token}`)
  // FormData sets its own multipart boundary; everything else this client sends is JSON.
  if (init.body && !(init.body instanceof FormData) && !headers.has('content-type'))
    headers.set('content-type', 'application/json')
  // A refused or dropped connection must not reach a page as the runtime's English "fetch failed".
  // A streamed answer (Asisten POS) passes its own, longer wait: the timer runs until the body ends.
  const timeout = AbortSignal.timeout(waitMs ?? timeoutMs())
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout
  // A timeout or an abort ends in the same catch as a refused connection: the caller sees "no answer" (status 0 on
  // the screen), never a hanging request that keeps a sale's check disabled until a reload.
  return fetch(`${posApiUrl()}${path}`, { ...init, headers, signal }).catch(() => {
    trySetStatus(503)
    throw new Error(API_DOWN)
  })
}
