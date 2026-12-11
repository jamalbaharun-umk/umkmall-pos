// The till's offline shell (off-till-08): `public/sw.js` keeps the last /kasir page and its build files so the till
// opens with no signal. Only a production build registers it (dev serves unhashed modules the worker never caches).

/** Registers the worker once per page load; a browser without service workers simply has no offline shell. */
export function registerOfflineShell(prod: boolean = import.meta.env.PROD): void {
  if (!prod || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  navigator.serviceWorker.register('/sw.js').catch(() => {})
}

/** Called when the till opens online: the worker fetches a fresh copy of /kasir (an in-app link makes no request). */
export function refreshTillCopy(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !navigator.onLine) return
  navigator.serviceWorker.ready.then((r) => r.active?.postMessage('refresh-till')).catch(() => {})
}

/**
 * g68g-02: a /kasir page the worker served by a navigation was already stored by it (`till()` in `public/sw.js`), so
 * asking for a fresh copy as the till opens would download the page a second time. True when that is the case: the
 * page's own navigation was to /kasir and the worker handled it (`workerStart` of the navigation timing is set; a
 * worker that only took over after the page loaded did not store it).
 */
export function servedByWorker(navigationUrl: string | undefined, workerStart: number | undefined): boolean {
  if (!workerStart || workerStart <= 0 || !navigationUrl) return false
  try {
    return new URL(navigationUrl).pathname.replace(/\/$/, '') === '/kasir'
  } catch {
    return false
  }
}

let openedOnce = false

/**
 * Called when the till opens. Only the first opening in a page that navigated to /kasir through the worker skips the
 * refresh; an in-app link to the till, or opening it again later in the same page, asks for a fresh copy as before.
 */
export function refreshTillCopyOnOpen(): void {
  const first = !openedOnce
  openedOnce = true
  if (first && typeof performance !== 'undefined') {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    if (servedByWorker(nav?.name, nav?.workerStart)) return
  }
  refreshTillCopy()
}

/**
 * Called after a sign-in or a session swap done by a server function (PIN, Google sign-in, helper start and end): the
 * worker deletes the previous person's /kasir copy. Resolves once it did, or after `waitMs` when no worker answers,
 * so a sign-in never hangs on it.
 */
export function forgetTillCopy(waitMs = 1000): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return Promise.resolve()
  const worker = navigator.serviceWorker.controller
  if (!worker || typeof MessageChannel === 'undefined') return Promise.resolve()
  return new Promise<void>((done) => {
    const timer = setTimeout(done, waitMs)
    const channel = new MessageChannel()
    channel.port1.onmessage = () => {
      clearTimeout(timer)
      done()
    }
    try {
      worker.postMessage('forget-till', [channel.port2])
    } catch {
      clearTimeout(timer)
      done()
    }
  })
}
