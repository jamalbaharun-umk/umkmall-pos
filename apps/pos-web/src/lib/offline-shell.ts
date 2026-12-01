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
