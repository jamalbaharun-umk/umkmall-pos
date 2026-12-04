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
      delete: async (r: Request | string) => m.delete(keyOf(r)),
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
  runInNewContext(SOURCE, { self, caches, fetch: fetchFn, Request, Response, Headers, URL, Promise, Set })

  /** Sends one request through the worker: the response it answers, or null when it leaves it to the browser. */
  async function send(path: string, init: { method?: string; navigate?: boolean } = {}): Promise<Response | null> {
    const request = new Request(new URL(path, ORIGIN), { method: init.method ?? 'GET' })
    let answer: Promise<Response> | null = null
    handlers.fetch({ request: init.navigate ? withMode(request) : request, respondWith: (p: Promise<Response>) => (answer = p) })
    return answer
  }
  const withMode = (r: Request) => new Proxy(r, { get: (t, k) => (k === 'mode' ? 'navigate' : Reflect.get(t, k, t)) })
  const message = (data: string, ports: { postMessage: (m: unknown) => void }[] = []) => {
    let done: Promise<unknown> = Promise.resolve()
    handlers.message({ data, ports, waitUntil: (p: Promise<unknown>) => (done = p) })
    return done
  }
  return { send, message, stores, cached: async (p: string) => (await open('pos-kasir-shell-v1')).match(p) }
}

const html = (body: string, url = `${ORIGIN}/kasir`) => {
  const r = new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'self'" },
  })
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

  it('keeps every chunk of the build list too, so a page never opened still loads offline (V3f-02)', async () => {
    network.current = async (req) => {
      const path = new URL(req.url).pathname
      if (path === '/kasir') return html('<script src="/assets/main-abc.js"></script>till')
      if (path === '/build-assets.json')
        return new Response(JSON.stringify(['/assets/laporan-hasil-promosi-1.js', '/assets/app-1.css', '../evil.js']), { status: 200 })
      return new Response('asset', { status: 200 })
    }
    await sw.send('/kasir', { navigate: true })
    expect(await sw.cached('/assets/laporan-hasil-promosi-1.js')).toBeTruthy()
    expect(await sw.cached('/assets/app-1.css')).toBeTruthy()
    expect(await sw.cached('../evil.js')).toBeUndefined()
  })

  it('the offline page for any other address loads again by itself when the signal returns (V3f-02)', async () => {
    const page = await (await sw.send('/laporan/hasil-promosi', { navigate: true }))!.text()
    expect(page).toContain('Halaman ini butuh sinyal')
    expect(page).toContain('addEventListener("online"')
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

  it('a sign-in done by a server function (forget-till) deletes the copy and answers once it is gone', async () => {
    network.current = async () => html('the owner till')
    await sw.send('/kasir', { navigate: true })
    expect(await sw.cached('/kasir')).toBeTruthy()
    const answers: unknown[] = []
    await sw.message('forget-till', [{ postMessage: (m) => answers.push(m) }])
    expect(await sw.cached('/kasir')).toBeUndefined()
    expect(answers).toEqual(['forgotten'])
    network.current = offline
    await expect(sw.send('/kasir', { navigate: true })).rejects.toThrow('Failed to fetch')
  })

  it('leaves server functions, other pages and other writes to the network', async () => {
    expect(await sw.send('/_serverFn/abc')).toBeNull()
    expect(await sw.send('/_serverFn/abc', { method: 'POST' })).toBeNull()
    expect(await sw.send('https://fonts.googleapis.com/css2')).toBeNull()
  })

  it('another page opened by address answers in words when there is no signal (R9-a3-03), the network otherwise', async () => {
    network.current = async () => html('laporan')
    expect(await (await sw.send('/laporan', { navigate: true }))!.text()).toBe('laporan')
    network.current = offline
    const res = (await sw.send('/laporan', { navigate: true }))!
    expect(res.status).toBe(503)
    expect(await res.text()).toMatch(/Halaman ini butuh sinyal/)
  })

  it('keeps the page headers on the offline copy, without the network transfer headers', async () => {
    network.current = async () => {
      const r = html('till')
      // A compressed network answer: its body reaches the worker decoded, so these no longer describe it.
      for (const [k, v] of [['content-encoding', 'br'], ['content-length', '999'], ['transfer-encoding', 'chunked']]) r.headers.set(k, v)
      return r
    }
    await sw.send('/kasir', { navigate: true })
    network.current = offline
    const res = (await sw.send('/kasir', { navigate: true }))!
    expect(res.headers.get('content-security-policy')).toBe("default-src 'self'")
    expect(res.headers.get('content-type')).toContain('text/html')
    for (const h of ['content-encoding', 'content-length', 'transfer-encoding']) expect(res.headers.get(h)).toBeNull()
    expect(await res.text()).toBe('till')
  })

  it('a refresh still on its way when the person signs out is not stored after it', async () => {
    let release: (r: Response) => void = () => {}
    network.current = (req) =>
      new URL(req.url).pathname === '/kasir' ? new Promise<Response>((ok) => (release = ok)) : Promise.resolve(new Response(''))
    const refresh = sw.message('refresh-till')
    await new Promise((r) => setTimeout(r, 0))
    await sw.send('/keluar', { method: 'POST' })
    release(html('the previous cashier'))
    await refresh
    expect(await sw.cached('/kasir')).toBeUndefined()
  })

  it('a new deploy drops the build files the new page no longer names', async () => {
    const page = (main: string) => async (req: Request) =>
      new URL(req.url).pathname === '/kasir'
        ? html(`<script src="/assets/${main}.js"></script><link href="/assets/app-1.css">`)
        : new Response('asset')
    network.current = page('main-old')
    await sw.send('/kasir', { navigate: true })
    await sw.send('/assets/lazy-old.js') // a route chunk loaded later, cached on use
    expect(await sw.cached('/assets/lazy-old.js')).toBeTruthy()
    // the same build again keeps what was cached on use
    await sw.send('/kasir', { navigate: true })
    expect(await sw.cached('/assets/lazy-old.js')).toBeTruthy()

    network.current = page('main-new')
    await sw.send('/kasir', { navigate: true })
    expect(await sw.cached('/assets/main-old.js')).toBeUndefined()
    expect(await sw.cached('/assets/lazy-old.js')).toBeUndefined()
    expect(await sw.cached('/assets/main-new.js')).toBeTruthy()
    expect(await sw.cached('/assets/app-1.css')).toBeTruthy()
  })
})

describe('opening the till asks for no second copy (g68g-02)', () => {
  it('skips the refresh only for a /kasir navigation the worker handled', async () => {
    const { servedByWorker } = await import('./offline-shell')
    expect(servedByWorker('https://kasir.test/kasir', 12.5)).toBe(true)
    expect(servedByWorker('https://kasir.test/kasir/', 3)).toBe(true)
    expect(servedByWorker('https://kasir.test/kasir?menunggu=daftar', 3)).toBe(true)
    // the worker did not handle the navigation (first visit, or it took over later)
    expect(servedByWorker('https://kasir.test/kasir', 0)).toBe(false)
    expect(servedByWorker('https://kasir.test/kasir', undefined)).toBe(false)
    // the page navigated elsewhere and reached the till by an in-app link
    expect(servedByWorker('https://kasir.test/', 4)).toBe(false)
    expect(servedByWorker('https://kasir.test/kasir/riwayat', 4)).toBe(false)
    expect(servedByWorker(undefined, 4)).toBe(false)
  })
})
