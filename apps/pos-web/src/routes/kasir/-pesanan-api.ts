import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import { refusalOf } from '@/lib/refusal'
import type { CatalogOrders, RejectReason } from './-pesanan'

// G2b "Pesanan masuk": the catalogue's orders at the till (pos-api: sales.create).

export type Answer<T> = { ok: true; data: T } | { ok: false; error: string; status: number }

async function call<T>(path: string, init?: RequestInit): Promise<Answer<T>> {
  const res = await api(path, init).catch((e: unknown) => {
    if (isRedirect(e)) throw e
    return null
  })
  if (!res) return { ok: false, status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }
  if (!res.ok) return { ok: false, status: res.status, error: (await refusalOf(res)).error }
  return { ok: true, data: (await res.json()) as T }
}

export const countCatalogOrders = createServerFn().handler(() => call<{ pending: number }>('/catalog-orders/count'))

export const listCatalogOrders = createServerFn()
  .validator((d: { page: number; perPage: number }) => d)
  .handler(({ data }) => call<CatalogOrders>(`/catalog-orders?page=${data.page}&perPage=${data.perPage}`))

export const acceptCatalogOrder = createServerFn({ method: 'POST' })
  .validator((id: string) => id)
  .handler(({ data }) =>
    call<{ holdId: string; holdNumber?: number; code: string }>(`/catalog-orders/${encodeURIComponent(data)}/accept`, {
      method: 'POST',
    }),
  )

export const rejectCatalogOrder = createServerFn({ method: 'POST' })
  .validator((d: { id: string; reason: RejectReason; note: string }) => d)
  .handler(({ data }) =>
    call<{ ok: true }>(`/catalog-orders/${encodeURIComponent(data.id)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason: data.reason, note: data.note }),
    }),
  )

/** "Tolak semua": every pending order of the store at once (pos-api: sales.create). */
export const rejectAllCatalogOrders = createServerFn({ method: 'POST' })
  .validator((d: { reason: RejectReason; note: string }) => d)
  .handler(({ data }) =>
    call<{ rejected: number }>('/catalog-orders/reject-all', {
      method: 'POST',
      body: JSON.stringify({ reason: data.reason, note: data.note }),
    }),
  )
