import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { beforeEach, describe, expect, it } from 'vitest'

// off-till-08: `public/sw.js` runs in a sandbox with an in-memory Cache Storage and a scripted network, so each rule
// of the worker is checked without a browser.
const SOURCE = readFileSync(join(__dirname, '..', '..', 'public', 'sw.js'), 'utf8')
const ORIGIN = 'https://kasir.test'

type Handler = (event: unknown) => void
type Net = (req: Request) => Promise<Response>

function boot(network: { current: Net }) {
  const stores = new Map<string, Map<string, Response>>()
  const keyOf = (r: Request | string) => new URL(typeof r === 'string' ? r : r.url, ORIGIN).pathname
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map())
    const m = stores.get(name)!
    return {
      match: async (r: Request | string) => m.get(keyOf(r))?.clone(),
      put: async (r: Request | string, res: Response) => void m.set(keyOf(r), res),
      keys: async () => [...m.keys()],
    }
  }
  const caches = {
    open,
    delete: async (name: string) => stores.delete(name),
    keys: async () => [...stores.keys()],
  }
  const handlers: Record<string, Handler> = {}
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, h: Handler) => (handlers[type] = h),
    skipWaiting: () => {},
    clients: { claim: async () => {} },
  }
  const fetchFn = (input: Request | string) => network.current(typeof input === 'string' ? new Request(new URL(input, ORIGIN)) : input)
  runInNewContext(SOURCE, { self, caches, fetch: fetchFn, Request, Response, URL, Promise, Set })

  /** Sends one request through the worker: the response it answers, or null when it leaves it to the browser. */
  async function send(path: string, init: { method?: string; navigate?: boolean } = {}): Promise<Response | null> {
    const request = new Request(new URL(path, ORIGIN), { method: init.method ?? 'GET' })
    let answer: Promise<Response> | null = null
    handlers.fetch({ request: init.navigate ? withMode(request) : request, respondWith: (p: Promise<Response>) => (answer = p) })
    return answer
  }
  const withMode = (r: Request) => new Proxy(r, { get: (t, k) => (k === 'mode' ? 'navigate' : Reflect.get(t, k, t)) })
  return { send, stores, cached: async (p: string) => (await open('pos-kasir-shell-v1')).match(p) }
}

const html = (body: string, url = `${ORIGIN}/kasir`) => {
  const r = new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
  Object.defineProperty(r, 'url', { value: url })
  return r
}
const offline: Net = async () => {
  throw new TypeError('Failed to fetch')
}

describe('offline till shell (sw.js)', () => {
  const network = { current: offline as Net }
  let sw: ReturnType<typeof boot>
  beforeEach(() => {
    network.current = offline
    sw = boot(network)
  })

  it('keeps the /kasir page loaded online, with the build files it names, and serves it when offline', async () => {
    network.current = async (req) =>
      new URL(req.url).pathname === '/kasir'
        ? html('<script src="/assets/main-abc.js"></script><link href="/assets/app-1.css">till v1')
        : new Response('asset', { status: 200 })
    expect(await (await sw.send('/kasir', { navigate: true }))!.text()).toContain('till v1')
    expect(await sw.cached('/assets/main-abc.js')).toBeTruthy()
    expect(await sw.cached('/assets/app-1.css')).toBeTruthy()

    network.current = offline
    expect(await (await sw.send('/kasir?menunggu=daftar', { navigate: true }))!.text()).toContain('till v1')
    expect(await (await sw.send('/assets/main-abc.js'))!.text()).toBe('asset')
  })

  it('without a kept copy, an offline /kasir still fails as before', async () => {
    await expect(sw.send('/kasir', { navigate: true })).rejects.toThrow('Failed to fetch')
  })

  it('signing in or out, or a /kasir that redirects away, deletes the copy', async () => {
    network.current = async () => html('till')
    await sw.send('/kasir', { navigate: true })
    expect(await sw.cached('/kasir')).toBeTruthy()
    await sw.send('/keluar', { method: 'POST' })
    expect(await sw.cached('/kasir')).toBeUndefined()

    await sw.send('/kasir', { navigate: true })
    await sw.send('/masuk/dev', { method: 'POST' })
    expect(await sw.cached('/kasir')).toBeUndefined()

    await sw.send('/kasir', { navigate: true })
    network.current = async () => {
      const r = html('sign-in page', `${ORIGIN}/`)
      Object.defineProperty(r, 'redirected', { value: true })
      return r
    }
    await sw.send('/kasir', { navigate: true })
    expect(await sw.cached('/kasir')).toBeUndefined()
  })

  it('leaves server functions, other pages and other writes to the network', async () => {
    expect(await sw.send('/_serverFn/abc')).toBeNull()
    expect(await sw.send('/_serverFn/abc', { method: 'POST' })).toBeNull()
    expect(await sw.send('/laporan', { navigate: true })).toBeNull()
    expect(await sw.send('https://fonts.googleapis.com/css2')).toBeNull()
  })
})
