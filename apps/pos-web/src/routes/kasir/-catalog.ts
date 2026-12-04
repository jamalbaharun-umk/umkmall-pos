import { exactMatch, normalizeCode } from '../../lib/barcode-scan'
import type { Product } from './-api'

// Plan 2026-12-04-001: the till finds every product. pos-api searches and pages the catalog; these are the pure rules
// around it (which page to ask for, what the device answers without signal, which products the till knows).

/** Rows per page of the till grid, pos-api's largest page. */
export const TILL_PAGE_SIZE = 100
/** The pause after the last key before the search is sent. */
export const TILL_SEARCH_DEBOUNCE_MS = 250
/** The device keeps at most this many products for use without signal (50 pages). */
export const DEVICE_CATALOG_MAX = 5000
/** The device copy is filled again once it is older than this. */
export const DEVICE_CATALOG_FRESH_MS = 30 * 60 * 1000
/** Ids per lookup of products past the first page (pos-api's `ids` limit). */
export const IDS_PER_LOOKUP = 100

export const ALL_CATEGORIES = 'semua'

export type TillCategory = { id: string; name: string; count: number }

export type TillQuery = {
  q?: string
  categoryId?: string
  page?: number
  ids?: readonly string[]
  variantGroupId?: string
  facets?: boolean
}

/** pos-api path for one page of what the till sells: active products of every type but ingredients. */
export function tillProductsPath(query: TillQuery = {}): string {
  const params = new URLSearchParams({ use: 'sale', active: 'true', perPage: String(TILL_PAGE_SIZE) })
  const q = (query.q ?? '').trim().slice(0, 100)
  if (q) params.set('q', q)
  if (query.categoryId && query.categoryId !== ALL_CATEGORIES) params.set('categoryId', query.categoryId)
  if (query.page && query.page > 1) params.set('page', String(query.page))
  if (query.ids?.length) params.set('ids', [...new Set(query.ids)].slice(0, IDS_PER_LOOKUP).join(','))
  if (query.variantGroupId) params.set('variantGroupId', query.variantGroupId)
  if (query.facets) params.set('facets', 'categories')
  return `/catalog/products?${params.toString()}`
}

/** True when the grid shows the first page as loaded with the till: no search, every category. */
export const isBrowsingFirstPage = (q: string, category: string) => !q.trim() && category === ALL_CATEGORIES

/**
 * Without signal: the device's products in the chosen category where every word is in the name, the SKU or a barcode
 * (as pos-api's search), in the device's order.
 */
export function searchDevice(products: readonly Product[], q: string, category: string): Product[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return products.filter((p) => {
    if (category !== ALL_CATEGORIES && p.category.id !== category) return false
    const hay = `${p.name} ${p.sku}`.toLowerCase()
    const codes = (p.barcodes ?? []).map((b) => b.toLowerCase())
    return words.every((w) => hay.includes(w) || codes.some((c) => c.includes(w)))
  })
}

/** Without signal: the device's product whose barcode equals the scanned code, or null. */
export function findDeviceBarcode(products: readonly Product[], code: string): Product | null {
  if (!normalizeCode(code)) return null
  return exactMatch(
    products.map((p) => ({ ...p, barcodes: p.barcodes ?? [] })),
    code,
  )
}

/** Categories with counts, computed from the device's products (used without signal), by name. */
export function deviceCategories(products: readonly Product[]): TillCategory[] {
  const byId = new Map<string, TillCategory>()
  for (const p of products) {
    const c = byId.get(p.category.id)
    if (c) c.count++
    else byId.set(p.category.id, { id: p.category.id, name: p.category.name, count: 1 })
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'id'))
}

/** Every product the till has seen, by id; a later copy of a product replaces an older one. Returns a new map. */
export function mergeKnown(known: ReadonlyMap<string, Product>, ...lists: readonly (readonly Product[])[]): Map<string, Product> {
  const next = new Map(known)
  for (const list of lists) for (const p of list) next.set(p.id, p)
  return next
}

/** The ids a saved cart or a hold names that the till does not know yet (to be asked of pos-api or the device). */
export function missingIds(lines: unknown, known: ReadonlyMap<string, Product>): string[] {
  if (!Array.isArray(lines)) return []
  const ids = new Set<string>()
  for (const l of lines) {
    const id = (l as { productId?: unknown } | null)?.productId
    if (typeof id === 'string' && id && !known.has(id)) ids.add(id)
  }
  return [...ids]
}

/** "100 dari 342 produk" under the grid, only when not everything is shown. */
export function shownLabel(shown: number, total: number | null): string | null {
  if (total === null || total <= shown) return null
  return `Menampilkan ${shown.toLocaleString('id-ID')} dari ${total.toLocaleString('id-ID')} produk`
}

/** Whether pos-api says a next page exists. */
export const hasMorePages = (page: number, total: number) => page * TILL_PAGE_SIZE < total

/**
 * Why a till read failed (persona retest pr252-01). `refused`: pos-web answered with pos-api's error or pos-api out of
 * reach (a `Result` with `ok: false`): shown as an error, never as "no signal". `no_answer`: the call never reached
 * pos-web (the browser is offline, or the request itself failed): the device's copy may answer. `error`: anything
 * else, shown as an error.
 */
export function failureKind(e: unknown, offline: boolean): 'refused' | 'no_answer' | 'error' {
  if (!!e && typeof e === 'object' && (e as { ok?: unknown }).ok === false) return 'refused'
  if (offline || e instanceof TypeError) return 'no_answer'
  return 'error'
}

/** Why the grid has no results to show: no signal and no copy, the server out of reach, or a server error. */
export type SearchFailure = 'offline' | 'unreachable' | 'server'

/** The line of the grid's error state for each failure (persona retest pr252-01: a server error never says "koneksi"). */
export function searchFailureText(f: SearchFailure): string {
  if (f === 'offline') return NO_DEVICE_CATALOG
  if (f === 'unreachable') return 'Server kasir belum menjawab. Coba lagi sebentar lagi.'
  return 'Produk belum bisa dicari karena ada gangguan di sistem kami. Coba lagi sebentar lagi.'
}

/**
 * Said over the grid when the products come from the device: "no signal" only when the browser says so; with signal
 * the server did not answer (pr252-01).
 */
export const deviceCatalogNote = (online: boolean) =>
  online ? 'Server kasir belum menjawab. Produk dari HP ini, bisa belum terbaru.' : DEVICE_CATALOG_NOTE

/** Said over the grid when the products come from the device without signal. */
export const DEVICE_CATALOG_NOTE = 'Tidak ada sinyal. Produk dari HP ini, bisa belum terbaru.'
/** Said when there is no signal and the device has no copy yet. */
export const NO_DEVICE_CATALOG = 'Belum ada daftar produk di HP ini. Buka kasir sekali dengan sinyal, lalu cari lagi.'
