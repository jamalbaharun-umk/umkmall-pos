import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import { perPageFor } from '@/lib/paging.server'
import type { RestockPage } from './-restock'

// G1a "Daftar belanja": relays to pos-api's GET /restock. The draft purchase goes through the Pembelian screens'
// own createOrder (POST /purchasing/orders), so there is one way to write a purchase.

/** Suppliers per page: a page holds whole suppliers, so fewer than a row list. */
export const GROUP_PAGE_OPTIONS = [5, 10, 20] as const

export type RestockSearch = { days?: number; page?: number; perPage?: number }

const ERRORS: Record<number, string> = {
  403: 'Anda tidak punya izin untuk ini.',
  422: 'Pilihan hari tidak valid.',
}

export const loadRestock = createServerFn()
  .validator((d: RestockSearch) => d)
  .handler(async ({ data }): Promise<RestockPage> => {
    const q = new URLSearchParams({
      days: String(data.days ?? 7),
      page: String(Math.max(1, data.page ?? 1)),
      perPage: String(perPageFor(data.perPage, GROUP_PAGE_OPTIONS, 10)),
    })
    const res = await api(`/restock?${q}`)
    if (!res.ok) throw new Error(ERRORS[res.status] ?? 'Gagal memuat daftar belanja.')
    return (await res.json()) as RestockPage
  })
