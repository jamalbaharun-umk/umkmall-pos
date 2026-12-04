import { TILL_CATALOG_DB } from '../../lib/scoped-store'
import type { Product } from './-api'
// Wiped at sign-out and at a cashier switch by `clearOfflineCaches`.
import { DEVICE_CATALOG_FRESH_MS, DEVICE_CATALOG_MAX, TILL_PAGE_SIZE } from './-catalog'

// Plan 2026-12-04-001 D4: the device's copy of what the till sells, for use without signal. It lives in IndexedDB,
// not localStorage, so a large catalog never takes the space the sale outbox needs. One record per signed-in actor
// (a phone shared by two logins keeps two copies, never shows one login's copy to the other); sign-out wipes it.

export type DeviceCatalog = { at: number; products: Product[]; complete: boolean }

/** Where the copy is kept. The IndexedDB one below in the browser; an in-memory one in tests. */
export type CatalogStore = {
  get(actorId: string): Promise<DeviceCatalog | null>
  put(actorId: string, value: DeviceCatalog): Promise<void>
}

const DB_NAME = TILL_CATALOG_DB
const DB_STORE = 'catalogs'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function run<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(DB_STORE, mode)
        const req = act(tx.objectStore(DB_STORE))
        tx.oncomplete = () => {
          db.close()
          resolve(req.result)
        }
        tx.onerror = tx.onabort = () => {
          db.close()
          reject(tx.error)
        }
      }),
  )
}

const isCatalog = (x: unknown): x is DeviceCatalog =>
  !!x && typeof (x as DeviceCatalog).at === 'number' && Array.isArray((x as DeviceCatalog).products)

/** The browser's store, or null where IndexedDB is missing or refused (private mode, blocked site data, the server). */
export function deviceCatalogStore(): CatalogStore | null {
  try {
    if (typeof indexedDB === 'undefined') return null
  } catch {
    return null
  }
  return {
    get: (actorId) =>
      run('readonly', (s) => s.get(actorId) as IDBRequest<unknown>)
        .then((v) => (isCatalog(v) ? v : null))
        .catch(() => null),
    put: (actorId, value) => run('readwrite', (s) => s.put(value, actorId)).then(() => undefined),
  }
}

/** True when the copy was filled less than 30 minutes ago and is whole, so it need not be paged again. */
export function catalogIsFresh(c: DeviceCatalog | null, now = Date.now()): boolean {
  return !!c && c.complete && now - c.at >= 0 && now - c.at < DEVICE_CATALOG_FRESH_MS
}

export type CatalogPage = { data: Product[]; total: number }

/**
 * Fills the copy from pos-api, a page at a time, unless it is fresh. A page that gets no answer stops the fill and
 * keeps the old copy (a partial new one never replaces a whole old one). `live()` false stops it (the till closed).
 */
export async function warmDeviceCatalog(
  store: CatalogStore | null,
  actorId: string,
  fetchPage: (page: number) => Promise<CatalogPage>,
  { now = Date.now, live = () => true }: { now?: () => number; live?: () => boolean } = {},
): Promise<'fresh' | 'filled' | 'stopped'> {
  if (!store || !actorId) return 'stopped'
  const kept = await store.get(actorId).catch(() => null)
  if (catalogIsFresh(kept, now())) return 'fresh'
  const products: Product[] = []
  const pages = Math.ceil(DEVICE_CATALOG_MAX / TILL_PAGE_SIZE)
  let complete = false
  try {
    for (let page = 1; page <= pages; page++) {
      if (!live()) return 'stopped'
      const r = await fetchPage(page)
      products.push(...r.data)
      if (r.data.length < TILL_PAGE_SIZE || page * TILL_PAGE_SIZE >= r.total) {
        complete = true
        break
      }
    }
  } catch {
    return 'stopped'
  }
  // More than the device keeps: the newest 5,000 are kept and the copy counts as whole (it will not get bigger).
  if (!complete && products.length >= DEVICE_CATALOG_MAX) complete = true
  if (!complete || !live()) return 'stopped'
  const unique = [...new Map(products.map((p) => [p.id, p])).values()]
  await store.put(actorId, { at: now(), products: unique, complete }).catch(() => {})
  return 'filled'
}

/** An in-memory store, for tests and for a browser without IndexedDB (the copy lasts while the page is open). */
export function memoryCatalogStore(): CatalogStore {
  const kept = new Map<string, DeviceCatalog>()
  return {
    get: async (actorId) => kept.get(actorId) ?? null,
    put: async (actorId, value) => {
      kept.set(actorId, value)
    },
  }
}
