import type { Store } from './outbox'

// The customer picker and the credit check keep names and balances on the device, and a recipe saved without
// signal keeps its form (R9 a7-05). They are kept per signed-in
// actor (a phone shared by two logins never shows one login's customers to the other) and wiped at sign-out.

const SCOPED_PREFIXES = [
  'pos.member-picker.v1',
  'pos.member-credit.v1',
  'pos.till-warm.v1',
  'pos.recipe-draft.v1',
  'pos.assistant-chats.v1',
]
const SEP = '::'

/** `store` with every key tied to `actorId`; nothing (no cache at all) for a blank actor or no storage. */
export function scopedStore(store: Store | null, actorId: string): Store | null {
  if (!store || !actorId) return null
  return {
    getItem: (key) => store.getItem(`${key}${SEP}${actorId}`),
    setItem: (key, value) => store.setItem(`${key}${SEP}${actorId}`, value),
  }
}

/** The IndexedDB database of the till's device catalog (plan 2026-12-04-001), one record per actor. */
export const TILL_CATALOG_DB = 'pos-till-catalog'

/**
 * Removes the kept customers, balances and warm-up times of every actor from this device (sign-out), and the till's
 * device catalog.
 */
export function clearOfflineCaches(storage: Storage | null = safeLocalStorage()) {
  try {
    if (typeof indexedDB !== 'undefined') indexedDB.deleteDatabase(TILL_CATALOG_DB)
  } catch {
    // blocked storage keeps nothing to clear
  }
  if (!storage) return
  try {
    const doomed: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key && SCOPED_PREFIXES.some((p) => key === p || key.startsWith(`${p}${SEP}`))) doomed.push(key)
    }
    for (const key of doomed) storage.removeItem(key)
  } catch {
    // blocked storage keeps nothing to clear
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

const WARM_KEY = 'pos.till-warm.v1'
export const WARM_FRESH_MS = 10 * 60 * 1000

/** True when the till copied the customers less than ten minutes ago, so it need not page them again. */
export function warmIsFresh(store: Store | null, now = Date.now()): boolean {
  const at = Number(store?.getItem(WARM_KEY))
  return Number.isFinite(at) && at > 0 && now - at >= 0 && now - at < WARM_FRESH_MS
}

export function markWarm(store: Store | null, now = Date.now()) {
  try {
    store?.setItem(WARM_KEY, String(now))
  } catch {
    // a full storage only means the next visit copies again
  }
}
