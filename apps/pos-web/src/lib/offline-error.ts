// r8-02: a screen that needs the server, opened with no signal, fails with the browser's own message ("Failed to
// fetch", "Load failed"). Those get the offline screen instead of an English error.
const NETWORK_WORDS = /failed to fetch|networkerror|network request failed|load failed|fetch failed|err_internet_disconnected/i

export function looksOffline(error: unknown, online: boolean = typeof navigator === 'undefined' ? true : navigator.onLine): boolean {
  if (!online) return true
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return NETWORK_WORDS.test(text)
}

/** R9-a4-06: closing the till and the drawer's cash book need the server; say so and say what still works. */
export function offlineExtra(pathname: string): string | null {
  if (pathname.startsWith('/kasir/tutup')) return 'Tutup kasir nanti, saat ada sinyal. Sampai itu, penjualan tetap bisa dicatat dan disimpan di HP.'
  if (pathname.startsWith('/kasir/kas-laci')) return 'Catat uang masuk atau keluar laci saat ada sinyal.'
  return null
}
