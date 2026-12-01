// Offline shell of the till (off-till-08). Lets /kasir open with no signal: the last /kasir page this device loaded
// online (its HTML carries the loader data dehydrated: who is signed in, the shift, products, prices, methods) and
// the hashed build assets it used. Nothing else is cached. Server functions and every non-GET request go to the
// network untouched, so the sale queue sees a lost connection exactly as it does without this worker.
//
// Privacy: the copy belongs to whoever was signed in. Signing in or out (POST /masuk/*, POST /keluar) and a /kasir
// load that no longer answers the till (signed out, session over) delete it, so the next person sees no stale till.
// The page carries no token: the session cookies are httpOnly and never in the HTML.

const CACHE = 'pos-kasir-shell-v1'
const SHELL = '/kasir'

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('pos-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// Every sign-in or sign-out starts a new epoch: a /kasir copy fetched before it (a refresh still on its way when the
// person signed out) is never stored after it.
let epoch = 0
const forget = () => {
  epoch++
  return caches.delete(CACHE)
}

async function till(request) {
  const started = epoch
  try {
    const res = await fetch(request)
    const url = new URL(res.url || request.url)
    const html = (res.headers.get('content-type') || '').includes('text/html')
    if (res.ok && html && url.pathname.replace(/\/$/, '') === SHELL) {
      const text = await res.clone().text()
      if (epoch !== started) return res
      const cache = await caches.open(CACHE)
      // The page's own headers are kept (content type, language, security headers), so the offline copy is served
      // as the page was. The body is stored decoded, so the transfer headers of the network answer would be false.
      const headers = new Headers(res.headers)
      for (const h of ['content-encoding', 'content-length', 'transfer-encoding']) headers.delete(h)
      await cache.put(SHELL, new Response(text, { status: 200, statusText: res.statusText, headers }))
      await keepAssets(cache, text)
    } else if (res.redirected || res.status === 401 || res.status === 403) {
      await forget()
    }
    return res
  } catch (err) {
    const cached = await caches.open(CACHE).then((c) => c.match(SHELL))
    if (cached) return cached
    throw err
  }
}

// Every hashed build file the page names (scripts, styles, route chunks in the router manifest), so the till opens
// offline even when this worker took over after those files had loaded. A page from a new deploy (its first script
// differs from the one kept) drops the files of the old build that the new page no longer names.
const BUILD = '/__build'
async function keepAssets(cache, html) {
  const paths = [...new Set(html.match(/\/assets\/[\w.-]+\.(?:js|css|woff2?|svg|png)/g) || [])]
  const build = paths.find((p) => p.endsWith('.js')) || ''
  const kept = await cache.match(BUILD)
  if (kept && (await kept.text()) !== build) {
    const names = new Set(paths)
    const old = (await cache.keys()).map((k) => new URL(typeof k === 'string' ? k : k.url, self.location.origin).pathname)
    await Promise.all(old.filter((p) => p.startsWith('/assets/') && !names.has(p)).map((p) => cache.delete(p)))
  }
  await cache.put(BUILD, new Response(build))
  await Promise.all(
    paths.map(async (p) => {
      if (await cache.match(p)) return
      const res = await fetch(p).catch(() => null)
      if (res && res.ok) await cache.put(p, res)
    }),
  )
}

async function asset(request) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(request)
  if (hit) return hit
  const res = await fetch(request)
  if (res.ok) await cache.put(request, res.clone())
  return res
}

// The page asks for a fresh copy each time the till opens online: a till reached by an in-app link never makes a
// navigation request of its own.
self.addEventListener('message', (event) => {
  if (event.data === 'refresh-till') event.waitUntil(till(new Request(new URL(SHELL, self.location.origin), { credentials: 'same-origin' })).catch(() => {}))
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (request.method === 'POST' && (url.pathname === '/keluar' || url.pathname.startsWith('/masuk/'))) {
    event.respondWith(forget().then(() => fetch(request)))
    return
  }
  if (request.method !== 'GET') return
  if (request.mode === 'navigate' && url.pathname.replace(/\/$/, '') === SHELL) {
    event.respondWith(till(request))
    return
  }
  if (url.pathname.startsWith('/assets/')) event.respondWith(asset(request))
})
