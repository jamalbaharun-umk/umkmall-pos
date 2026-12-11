import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import type { PageSearch } from '@/lib/paging'
import { pageParams } from '@/lib/paging.server'
import {
  parsePackages,
  parsePurchase,
  parsePurchasePage,
  parseReceipt,
  type Packages,
  type Purchase,
  type PurchasePage,
  type Receipt,
} from './-credits'

// Server functions of the buy-credits screen (plan 2026-12-11-006). pos-api decides everything (who may buy, the
// price, the status, when credits are granted); these only relay.

export type Fail = { ok: false; status: number; code?: string; error: string }
export type Answer<T> = { ok: true; data: T } | Fail

const OFFLINE = 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.'
const UNREADABLE = 'Jawaban server tidak bisa dibaca. Coba lagi.'
const enc = encodeURIComponent
const ID = /^[0-9a-f-]{36}$/i

async function call(path: string, init?: { method: 'POST'; body?: unknown; headers?: Record<string, string> }): Promise<Answer<unknown>> {
  const res = await api(path, {
    method: init?.method ?? 'GET',
    headers: init?.headers,
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  }).catch((e: unknown) => {
    if (isRedirect(e)) throw e // the session ended: go to sign-in
    return null
  })
  if (!res) return { ok: false, status: 0, error: OFFLINE }
  const body = (await res.json().catch(() => null)) as { message?: unknown; code?: unknown } | null
  if (res.ok) return { ok: true, data: body }
  return {
    ok: false,
    status: res.status,
    code: typeof body?.code === 'string' ? body.code : undefined,
    error: typeof body?.message === 'string' && res.status < 500 ? body.message : 'Aksi ini belum berhasil.',
  }
}

async function purchase(path: string, init?: Parameters<typeof call>[1]): Promise<Answer<Purchase>> {
  const r = await call(path, init)
  if (!r.ok) return r
  const data = parsePurchase(r.data)
  return data ? { ok: true, data } : { ok: false, status: 502, error: UNREADABLE }
}

export type CreditsScreen = {
  packages: Answer<Packages>
  history: Answer<PurchasePage>
  /** The purchase being paid (`?beli=`), when the address names one. */
  purchase: Answer<Purchase> | null
  /** The receipt shown (`?struk=`), when the address names one. */
  receipt: Answer<Receipt> | null
}

/** Everything the screen shows first: the packages, one page of the history, and the purchase or receipt the address names. */
export const loadCredits = createServerFn()
  .validator((d: PageSearch & { beli?: string; struk?: string }) => d)
  .handler(async ({ data }): Promise<CreditsScreen> => {
    const [packs, list, bought, slip] = await Promise.all([
      call('/assistant/credits/packages'),
      call(`/assistant/credits/purchases?${pageParams(data.page, data.perPage)}`),
      data.beli && ID.test(data.beli) ? purchase(`/assistant/credits/purchases/${enc(data.beli)}`) : null,
      data.struk && ID.test(data.struk) ? call(`/assistant/credits/purchases/${enc(data.struk)}/receipt`) : null,
    ])
    const packages = packs.ok ? parsePackages(packs.data) : null
    const receipt = slip?.ok ? parseReceipt(slip.data) : null
    return {
      packages: !packs.ok ? packs : packages ? { ok: true, data: packages } : { ok: false, status: 502, error: UNREADABLE },
      history: list.ok ? { ok: true, data: parsePurchasePage(list.data) } : list,
      purchase: bought,
      receipt: !slip ? null : !slip.ok ? slip : receipt ? { ok: true, data: receipt } : { ok: false, status: 502, error: UNREADABLE },
    }
  })

/** Starts a purchase. `key` names the owner's request: the same key after a failure answers the same purchase. */
export const buyCredits = createServerFn({ method: 'POST' })
  .validator((d: { package: string; key: string }) => d)
  .handler(({ data }) =>
    purchase('/assistant/credits/purchases', {
      method: 'POST',
      body: { package: data.package },
      headers: { 'Idempotency-Key': data.key },
    }),
  )

/** The poll (every 3 s): what pos-api knows; it grants the credits when the payment is in. */
export const getPurchase = createServerFn()
  .validator((id: string) => id)
  .handler(({ data }) => purchase(`/assistant/credits/purchases/${enc(data)}`))

/** "Cek pembayaran": the gateway is asked. */
export const checkPurchase = createServerFn({ method: 'POST' })
  .validator((id: string) => id)
  .handler(({ data }) => purchase(`/assistant/credits/purchases/${enc(data)}/check`, { method: 'POST' }))

export const cancelPurchase = createServerFn({ method: 'POST' })
  .validator((id: string) => id)
  .handler(({ data }) => purchase(`/assistant/credits/purchases/${enc(data)}/cancel`, { method: 'POST' }))
