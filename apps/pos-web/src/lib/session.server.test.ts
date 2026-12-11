import { beforeEach, describe, expect, it, vi } from 'vitest'

// The owner's sign-in through Clerk (plan 2026-12-11-009): the refresh sends Clerk's current session token; signing
// out ends the Clerk session.
const cookies = new Map<string, string>()
const set: string[] = []
vi.mock('@tanstack/react-start/server', () => ({
  getCookie: (name: string) => cookies.get(name),
  setCookie: (name: string, value: string) => {
    set.push(name)
    cookies.set(name, value)
  },
  deleteCookie: (name: string) => {
    cookies.delete(name)
  },
  getRequestHeader: (name: string) => headers.get(name),
}))
const headers = new Map<string, string>()
process.env.POS_API_URL = 'http://pos-api.test'
process.env.CLERK_PUBLISHABLE_KEY = 'pk_test_Y2xlcmsuZXhhbXBsZS5jb20k'

const {
  endOwnerSession,
  isSameOriginPost,
  nativeSid,
  takeClerkSignOut,
  refreshOwner,
  sameOriginRequest,
  setReturnTo,
  startSession,
  storeTillSession,
  takeLandingPath,
} = await import('./session.server')

const ownerToken = `h.${Buffer.from(JSON.stringify({ kind: 'owner' })).toString('base64url')}.s`
const CLERK = `h.${Buffer.from(JSON.stringify({ sid: 'sess_1' })).toString('base64url')}.s`

function posApi(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  })
  return calls
}

describe('owner session from a Clerk sign-in', () => {
  beforeEach(() => {
    cookies.clear()
    set.length = 0
    process.env.CLERK_PUBLISHABLE_KEY = 'pk_test_Y2xlcmsuZXhhbXBsZS5jb20k'
  })

  it("refreshes with Clerk's current session token, never stamped as a sign-in", async () => {
    cookies.set('__session', CLERK)
    const calls = posApi(200, { sessionToken: ownerToken, expiresIn: 900 })
    expect(await refreshOwner()).toBe(ownerToken)
    expect(calls[0].url).toBe('http://pos-api.test/auth/clerk/refresh')
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ token: CLERK })
    expect(cookies.get('pos_session')).toBe(ownerToken)
  })

  it('answers 401 without a call when there is no Clerk session or Clerk is off, and the refusal status otherwise', async () => {
    const calls = posApi(200, {})
    expect(await refreshOwner()).toBe(401)
    cookies.set('__session', 'not a token')
    expect(await refreshOwner()).toBe(401)
    cookies.set('__session', CLERK)
    delete process.env.CLERK_PUBLISHABLE_KEY
    expect(await refreshOwner()).toBe(401)
    expect(calls).toHaveLength(0)
    process.env.CLERK_PUBLISHABLE_KEY = 'pk_test_Y2xlcmsuZXhhbXBsZS5jb20k'
    posApi(401, { message: 'x' })
    expect(await refreshOwner()).toBe(401)
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed')
    })
    expect(await refreshOwner()).toBe(0)
  })

  it('signing out ends the Clerk session at pos-api and drops every session cookie, even when pos-api is down', async () => {
    for (const [k, v] of [['pos_session', ownerToken], ['__session', CLERK], ['pos_umkmall', '{}'], ['pos_me', '{}']]) cookies.set(k, v)
    const calls = posApi(204, {})
    await endOwnerSession()
    expect(calls.map((c) => c.url)).toEqual(['http://pos-api.test/auth/clerk/sign-out'])
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ token: CLERK })
    for (const k of ['pos_session', 'pos_umkmall', 'pos_me']) expect(cookies.has(k)).toBe(false)
    // the sign-in page signs Clerk out in the browser too, once
    expect(takeClerkSignOut()).toBe(true)
    expect(takeClerkSignOut()).toBe(false)
    cookies.set('pos_session', ownerToken)
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed')
    })
    await endOwnerSession()
    expect(cookies.has('pos_session')).toBe(false)
  })

  it("a cashier's sign-out ends the cashier session at pos-api with its own token", async () => {
    const cashierToken = `h.${Buffer.from(JSON.stringify({ kind: 'cashier' })).toString('base64url')}.s`
    cookies.set('pos_session', cashierToken)
    const calls = posApi(204, {})
    await endOwnerSession()
    expect(calls.map((c) => c.url)).toEqual(['http://pos-api.test/auth/pin/sign-out'])
    expect(cookies.has('pos_session')).toBe(false)
  })

  it('names the Clerk session a handover parks', () => {
    expect(nativeSid()).toBeUndefined()
    cookies.set('__session', CLERK)
    expect(nativeSid()).toBe('sess_1')
  })
})

describe('a cashier PIN sign-in on a browser the owner used (security audit 2026-12-04)', () => {
  beforeEach(() => {
    cookies.clear()
    set.length = 0
  })

  it("ends the owner's Clerk session and drops the last /tenant/me before storing the cashier token", async () => {
    for (const [k, v] of [['pos_session', ownerToken], ['__session', CLERK], ['pos_me', '{}'], ['pos_device', 'd']]) cookies.set(k, v)
    const calls = posApi(204, {})
    await storeTillSession('cashier-token', 43200)
    expect(calls.map((c) => c.url)).toEqual(['http://pos-api.test/auth/clerk/sign-out'])
    expect(cookies.get('pos_session')).toBe('cashier-token')
    expect(cookies.has('pos_me')).toBe(false)
    expect(cookies.get('pos_device')).toBe('d')
  })

  it('still stores the cashier token when pos-api cannot be reached, and calls nothing without a Clerk session', async () => {
    cookies.set('__session', CLERK)
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed')
    })
    await storeTillSession('cashier-token', 43200)
    expect(cookies.get('pos_session')).toBe('cashier-token')
    cookies.delete('__session')
    const calls = posApi(204, {})
    await storeTillSession('cashier-token', 43200)
    expect(calls).toHaveLength(0)
  })
})

describe('where a sign-in lands (UMK-2054)', () => {
  beforeEach(() => cookies.clear())

  it('the POS home by default; Keamanan once after "Masuk lagi"', () => {
    expect(takeLandingPath()).toBe('/?masuk=1')
    setReturnTo('keamanan')
    expect(cookies.get('pos_kembali')).toBe('keamanan')
    expect(takeLandingPath()).toBe('/pengaturan/keamanan?lupa=1')
    // used once
    expect(cookies.has('pos_kembali')).toBe(false)
    expect(takeLandingPath()).toBe('/?masuk=1')
  })

  it('a cookie value that is not a listed key lands on the home, never on a path of its own', () => {
    for (const forged of ['https://evil.example/', '//evil.example', '/pengaturan/keamanan', 'constructor', '']) {
      cookies.set('pos_kembali', forged)
      expect(takeLandingPath()).toBe('/?masuk=1')
    }
  })
})

describe('isSameOriginPost: /masuk/ulang only from the POS itself (UMK-2054)', () => {
  const POS = 'https://pos.umkmall.id'

  it('Sec-Fetch-Site decides when sent: only same-origin passes, whatever Origin says', () => {
    expect(isSameOriginPost({ secFetchSite: 'same-origin', posWebUrl: POS })).toBe(true)
    for (const site of ['same-site', 'cross-site', 'none', ''])
      expect(isSameOriginPost({ secFetchSite: site, origin: POS, posWebUrl: POS })).toBe(false)
  })

  it('without it, the Origin must be the POS origin (POS_WEB_URL)', () => {
    expect(isSameOriginPost({ origin: POS, posWebUrl: `${POS}/` })).toBe(true)
    for (const origin of [
      'https://evil.example',
      'https://umkmall.id',
      'http://pos.umkmall.id',
      'https://pos.umkmall.id.evil.example',
      'null',
      'not a url',
      '',
    ])
      expect(isSameOriginPost({ origin, posWebUrl: POS, host: 'pos.umkmall.id' })).toBe(false)
    // No header at all: refused.
    expect(isSameOriginPost({ posWebUrl: POS })).toBe(false)
  })

  it('without POS_WEB_URL (local work), the Origin must be this request\'s host', () => {
    expect(isSameOriginPost({ origin: 'http://localhost:3101', host: 'localhost:3101' })).toBe(true)
    expect(isSameOriginPost({ origin: 'http://localhost:9999', host: 'localhost:3101' })).toBe(false)
    expect(isSameOriginPost({ origin: 'http://localhost:3101' })).toBe(false)
  })

  it('reads the request being served', () => {
    process.env.POS_WEB_URL = POS
    try {
      headers.clear()
      expect(sameOriginRequest()).toBe(false)
      headers.set('origin', POS)
      expect(sameOriginRequest()).toBe(true)
      headers.set('sec-fetch-site', 'cross-site')
      expect(sameOriginRequest()).toBe(false)
    } finally {
      delete process.env.POS_WEB_URL
      headers.clear()
    }
  })
})
