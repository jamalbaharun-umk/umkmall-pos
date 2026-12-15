import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import type { Proposals } from './-usulan'

// G2a "Usulan asisten": relays to pos-api's /proposals routes. The win-back voucher goes through POST /vouchers,
// the same route as the Voucher screen.

type Plain = Record<string, string | number | boolean | null>
export type Result<T = Plain> =
  | { ok: true; data: T }
  | { ok: false; error: string; status?: number; code?: string; errors?: Record<string, string> }

const ERRORS: Record<number, string> = {
  403: 'Anda tidak punya izin untuk ini.',
  404: 'Data tidak ditemukan, mungkin sudah dihapus.',
  422: 'Data belum benar. Periksa isian Anda.',
}

async function mutate<T = Plain>(path: string, method: string, body?: unknown): Promise<Result<T>> {
  const res = await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (res.ok) return { ok: true, data: json as T }
  // 409 and 422 carry a safe Indonesian message from pos-api.
  if ((res.status === 409 || res.status === 422) && typeof json.message === 'string')
    return {
      ok: false,
      status: res.status,
      error: json.message,
      code: typeof json.code === 'string' ? json.code : undefined,
      errors: json.errors && typeof json.errors === 'object' ? (json.errors as Record<string, string>) : undefined,
    }
  return { ok: false, status: res.status, error: ERRORS[res.status] ?? 'Gagal menyimpan, coba lagi.' }
}

export const loadProposals = createServerFn().handler(async (): Promise<Proposals> => {
  const res = await api('/proposals')
  if (!res.ok) throw new Error(ERRORS[res.status] ?? 'Usulan belum bisa dimuat.')
  return (await res.json()) as Proposals
})

export type PriceChange = { id: string; status: string; effectiveAt: string | null; oldPrice: number; newPrice: number }

export const changePrice = createServerFn({ method: 'POST' })
  .validator((d: { productId: string; price: number; when: 'now' | 'tomorrow' }) => d)
  .handler(({ data }) => mutate<PriceChange>('/proposals/price', 'POST', data))

export const undoPrice = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => d)
  .handler(({ data }) => mutate<{ status: string; price: number }>(`/proposals/price/${encodeURIComponent(data.id)}/undo`, 'POST'))

type Kind = 'price' | 'winback' | 'kasbon' | 'restock'

export const dismissProposal = createServerFn({ method: 'POST' })
  .validator((d: { kind: Kind; key: string; undo?: boolean }) => d)
  .handler(({ data }) =>
    mutate(data.undo ? '/proposals/dismiss/undo' : '/proposals/dismiss', 'POST', { kind: data.kind, key: data.key }),
  )

/** Records that a WhatsApp message was opened for a customer, so the same person is not proposed again soon. */
export const recordOutreach = createServerFn({ method: 'POST' })
  .validator((d: { kind: 'winback' | 'kasbon'; memberId: string }) => d)
  .handler(({ data }) => mutate<{ at: string; first: boolean }>('/proposals/outreach', 'POST', data))

export const saveTarget = createServerFn({ method: 'POST' })
  .validator((d: { priceTargetPercent: number }) => d)
  .handler(({ data }) => mutate('/proposals/settings', 'PUT', data))

export const createWinbackVoucher = createServerFn({ method: 'POST' })
  .validator(
    (d: {
      name: string
      code: string
      type: 'flat'
      nominal: number
      kuota: number
      startDate: string
      expired: string
      minimalBuying: number
    }) => d,
  )
  .handler(({ data }) => mutate('/vouchers', 'POST', data))

/** A win-back voucher made earlier on this screen: its quota raised to the people chosen now. */
export const raiseWinbackVoucher = createServerFn({ method: 'POST' })
  .validator((d: { id: string; kuota: number }) => d)
  .handler(({ data }) => mutate(`/vouchers/${encodeURIComponent(data.id)}`, 'PATCH', { kuota: data.kuota }))

/** A win-back voucher made earlier on this screen and no longer wanted (the box was unticked). */
export const dropWinbackVoucher = createServerFn({ method: 'POST' })
  .validator((id: string) => id)
  .handler(({ data }) => mutate(`/vouchers/${encodeURIComponent(data)}`, 'DELETE'))

/** The till's "Harga baru" tag: products whose price changed in the last 24 hours. Empty when it cannot be read. */
export const loadNewPrices = createServerFn().handler(async (): Promise<string[]> => {
  const res = await api('/proposals/price-changes/recent').catch(() => null)
  if (!res?.ok) return []
  const json = (await res.json().catch(() => ({}))) as { productIds?: unknown }
  return Array.isArray(json.productIds) ? json.productIds.filter((x): x is string => typeof x === 'string') : []
})
