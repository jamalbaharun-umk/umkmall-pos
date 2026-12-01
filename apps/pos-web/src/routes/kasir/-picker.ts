// UMK-2172 (design 64): the cashier picker gets a "Cari nama" field once the names no longer fit at a glance.

/** More names than this and the picker shows the search field. */
export const PICKER_SEARCH_AFTER = 6

/** The staff whose name holds every word typed, in any case; everyone for an empty search. */
export function filterStaff<T extends { name: string }>(staff: T[], q: string): T[] {
  const words = q.trim().toLocaleLowerCase('id-ID').split(/\s+/).filter(Boolean)
  if (words.length === 0) return staff
  return staff.filter((s) => {
    const name = s.name.toLocaleLowerCase('id-ID')
    return words.every((w) => name.includes(w))
  })
}

// R9: a long list makes a cashier hunt for their own name. The device remembers who signed in last (ids only) and
// lists them first; everyone else keeps the server's order.
const RECENT_KEY = 'pos.recent-cashiers.v1'
const RECENT_MAX = 5
type RecentStore = Pick<Storage, 'getItem' | 'setItem'>

export function recentCashierIds(store: RecentStore | null): string[] {
  try {
    const raw = JSON.parse(store?.getItem(RECENT_KEY) ?? '[]') as unknown
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : []
  } catch {
    return []
  }
}

export function rememberCashier(store: RecentStore | null, id: string) {
  try {
    store?.setItem(RECENT_KEY, JSON.stringify([id, ...recentCashierIds(store).filter((x) => x !== id)].slice(0, RECENT_MAX)))
  } catch {
    // a full or blocked storage only means no "recent" order
  }
}

/** The recent cashiers first, newest first; the rest in their own order. */
export function recentFirst<T extends { id: string }>(staff: T[], recent: string[]): T[] {
  const rank = (id: string) => {
    const i = recent.indexOf(id)
    return i === -1 ? recent.length : i
  }
  return staff.map((s, i) => ({ s, i })).sort((a, b) => rank(a.s.id) - rank(b.s.id) || a.i - b.i).map((x) => x.s)
}
