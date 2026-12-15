import { createServerFn } from '@tanstack/react-start'
import { getRequestHeader, getRequestIP } from '@tanstack/react-start/server'
import { buildForwardedFor } from '@/lib/pairing'
import { refusalOf } from '@/lib/refusal'
import { posApiUrl } from '@/lib/session.server'
import type { Sent } from './-wa'

// G2b "Katalog online" (plan 2026-12-15-006): the buyer's page has no POS session. These calls go to pos-api's
// public routes without one, passing the buyer's address on (pos-api counts reads and orders per address).

export type CatalogProduct = { id: string; name: string; price: number; categoryId: string | null; out: boolean; hasImage: boolean }
export type CatalogPage =
  | { state: 'missing' }
  | { state: 'closed'; store: { name: string } }
  | {
      state: 'open'
      store: { name: string; address: string; delivery: boolean; waPhone: string }
      categories: { id: string; name: string }[]
      total: number
      products: CatalogProduct[]
    }

export type Answer<T> = { ok: true; data: T } | { ok: false; error: string; status: number; code?: string; productIds?: string[] }

const UNREACHABLE = 'Katalog belum bisa dimuat. Sinyal putus atau server sibuk.'

function publicFetch(path: string, init: RequestInit = {}): Promise<Response | null> {
  const headers = new Headers(init.headers)
  if (init.body) headers.set('content-type', 'application/json')
  const forwarded = buildForwardedFor(getRequestHeader('x-forwarded-for'), getRequestIP() ?? undefined)
  if (forwarded) headers.set('x-forwarded-for', forwarded)
  return fetch(`${posApiUrl()}${path}`, { ...init, headers, signal: AbortSignal.timeout(15_000) }).catch(() => null)
}

export const slugOk = (s: string) => /^[a-z0-9][a-z0-9-]{2,40}$/.test(s)

export const loadCatalog = createServerFn()
  .validator((d: { slug: string; q: string; category?: string; page: number; perPage: number }) => d)
  .handler(async ({ data }): Promise<Answer<CatalogPage>> => {
    if (!slugOk(data.slug)) return { ok: true, data: { state: 'missing' } }
    const qs = new URLSearchParams({ q: data.q.slice(0, 60), page: String(data.page), perPage: String(data.perPage) })
    if (data.category) qs.set('category', data.category)
    const res = await publicFetch(`/public/catalog/${data.slug}?${qs.toString()}`)
    if (!res) return { ok: false, status: 0, error: UNREACHABLE }
    if (res.status === 404) return { ok: true, data: { state: 'missing' } }
    if (!res.ok) return { ok: false, status: res.status, error: UNREACHABLE }
    return { ok: true, data: (await res.json()) as CatalogPage }
  })

export type OrderBody = { name: string; delivery: boolean; note: string; lines: { productId: string; qty: number }[] }

export const sendOrder = createServerFn({ method: 'POST' })
  .validator((d: { slug: string; order: OrderBody }) => d)
  .handler(async ({ data }): Promise<Answer<Sent>> => {
    if (!slugOk(data.slug)) return { ok: false, status: 404, error: 'Katalog toko ini sedang tidak dibuka.' }
    const res = await publicFetch(`/public/catalog/${data.slug}/orders`, { method: 'POST', body: JSON.stringify(data.order) })
    if (!res) return { ok: false, status: 0, error: 'Pesanan belum terkirim. Sinyal putus atau server sibuk.' }
    if (!res.ok) {
      const body = (await res.clone().json().catch(() => ({}))) as { productIds?: unknown }
      const r = await refusalOf(res)
      const productIds = Array.isArray(body.productIds) ? body.productIds.filter((x): x is string => typeof x === 'string') : undefined
      return { ok: false, status: res.status, error: r.error, ...(r.code ? { code: r.code } : {}), ...(productIds ? { productIds } : {}) }
    }
    return { ok: true, data: (await res.json()) as Sent }
  })
