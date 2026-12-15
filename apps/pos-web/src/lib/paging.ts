/**
 * Paging rule (owner 2026-12-04): every table and list pages, and the store's data is never loaded whole. Lists that
 * grow page on the server (`page`/`perPage`, at most 100 rows a request); short bounded lists and report tables page
 * the rows they already hold. The footer is `ListPager` (components/list-pager.tsx), around @umkmall/ui `Pagination`.
 */

export const PER_PAGE = 20
export const PER_PAGE_OPTIONS = [10, 20, 50] as const
/** pos-api refuses a larger page (`perPage` max 100 on every list route). */
export const MAX_PER_PAGE = 100

export type PageSearch = { page?: number; perPage?: number }

/** `?page=` from the address: a whole number from 2 up, else the first page (kept out of the address). */
export function pageOf(v: unknown): number | undefined {
  const n = Math.floor(Number(v))
  return Number.isFinite(n) && n > 1 ? n : undefined
}

/**
 * `?perPage=` from the address: only an offered size is kept. Without one the default is the device's (phone 10,
 * else 20), chosen where the page is requested (`perPageFor` in paging.server.ts).
 */
export function perPageOf(v: unknown, options: readonly number[] = PER_PAGE_OPTIONS): number | undefined {
  const n = Number(v)
  return options.includes(n) ? n : undefined
}

/** Design 71: phones show 10 rows by default, wider screens 20. */
export const PHONE_PER_PAGE = 10

/** A phone browser by its user agent (the server picks the default page size before the first paint). */
export function isPhoneAgent(ua: string | undefined): boolean {
  return !!ua && /\b(iPhone|iPod)\b|Android.*Mobile|Mobile.*Firefox|\bMobi\b/.test(ua) && !/\biPad\b|Tablet/.test(ua)
}

export function pageCount(total: number, perPage: number): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / Math.max(1, perPage)))
}

/** "Menampilkan 21 sampai 40 dari 134 pembelian" (design 71: the word, no dash). */
export function rangeText(page: number, perPage: number, total: number, shown: number, noun: string): string {
  const first = (page - 1) * perPage + 1
  return `Menampilkan ${first} sampai ${Math.min(first + Math.max(shown, 1) - 1, total)} dari ${total} ${noun}`
}

/** Lists of this many rows or fewer show no footer at all (design 71). */
export const FOOTER_FROM = 11

export type Footer = { kind: 'none' | 'count' | 'pages'; pages: number; moveTo?: number }

/**
 * What the footer shows: nothing for ten rows or fewer, the count alone on one page, else the page buttons. A page
 * past the end (the address, or the last row of the last page was deleted) moves to the last page.
 */
export function footerOf(page: number, perPage: number, total: number, shown: number, from = FOOTER_FROM): Footer {
  const pages = pageCount(total, perPage)
  if (total > 0 && shown === 0 && page > pages) return { kind: 'pages', pages, moveTo: pages }
  if (total < from) return { kind: 'none', pages }
  return { kind: pages > 1 ? 'pages' : 'count', pages }
}

/** One page of rows the screen already holds (report tables, short lists). */
export function slicePage<T>(rows: readonly T[], page: number, perPage: number): T[] {
  const last = pageCount(rows.length, perPage)
  const p = Math.min(Math.max(1, Math.floor(page) || 1), last)
  return rows.slice((p - 1) * perPage, p * perPage)
}

/** `page=…&perPage=…` for a pos-api list request. */
export function pageQuery(page: number | undefined, perPage: number | undefined, fallback = PER_PAGE): string {
  return `page=${Math.max(1, page ?? 1)}&perPage=${Math.min(MAX_PER_PAGE, Math.max(1, perPage ?? fallback))}`
}
