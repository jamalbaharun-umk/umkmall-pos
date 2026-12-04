// Offline shell of the till (off-till-08). Lets /kasir open with no signal: the last /kasir page this device loaded
// online (its HTML carries the loader data dehydrated: who is signed in, the shift, products, prices, methods) and
// the hashed build assets it used. Nothing else is cached. Server functions and every non-GET request go to the
// network untouched, so the sale queue sees a lost connection exactly as it does without this worker.
//
// Privacy: the copy belongs to whoever was signed in. Signing in or out (POST /masuk/*, POST /keluar), a sign-in or
// session swap done by a server function (the page posts 'forget-till': PIN, WhatsApp code, helper start and end) and
// a /kasir load that no longer answers the till (signed out, session over) delete it, so the next person sees no
// stale till.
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
  const named = html.match(/\/assets\/[\w.-]+\.(?:js|css|woff2?|svg|png)/g) || []
  const build = named.find((p) => p.endsWith('.js')) || ''
  // V3f-02: every route chunk of this build too (about 3.6 MB), so a report never opened before still opens inside
  // the app with no signal and says so there, instead of this worker's bare page.
  const listed = await fetch('/build-assets.json')
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => [])
  const paths = [...new Set([...named, ...(Array.isArray(listed) ? listed.filter((p) => typeof p === 'string' && /^\/assets\/[\w.-]+$/.test(p)) : [])])]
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

function offlinePage() {
  const html = '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Butuh sinyal</title>'
    + '<style>body{margin:0;font-family:system-ui,sans-serif;color:#0b1f3a;background:#fff}main{max-width:28rem;margin:0 auto;padding:4rem 1rem;text-align:center}'
    + 'p{margin:.75rem 0;line-height:1.5}a{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 18px;margin:.25rem;border-radius:12px;font-weight:600;text-decoration:none;border:1px solid #0b5fd7;color:#0b5fd7}'
    + 'a.main{background:#0b5fd7;color:#fff}</style></head><body><main role="status"><p style="font-size:1.125rem;font-weight:600">Halaman ini butuh sinyal</p>'
    + '<p style="font-size:.875rem">Halaman ini dimuat lagi sendiri saat sinyal kembali. Kasir tetap bisa dipakai tanpa sinyal.</p>'
    + '<a href="">Coba lagi</a><a class="main" href="/kasir">Kembali ke kasir</a></main>'
    // V3f-02: loads the page again by itself when the signal returns, like the app's own signal screen.
    + '<script>addEventListener("online",function(){location.reload()})</script></body></html>'
  return new Response(html, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } })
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
// 'forget-till' answers on the port it came with once the copy is gone, so the page navigates only after that.
self.addEventListener('message', (event) => {
  if (event.data === 'forget-till') {
    const port = event.ports && event.ports[0]
    event.waitUntil(forget().catch(() => {}).then(() => port && port.postMessage('forgotten')))
    return
  }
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
  // R9-a3-03: any other page opened by address with no signal answers in words, not the browser's dinosaur or a blank page.
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => offlinePage()))
    return
  }
  if (url.pathname.startsWith('/assets/')) event.respondWith(asset(request))
})
