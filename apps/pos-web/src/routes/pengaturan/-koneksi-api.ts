import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import { parseConnections, parseOutbound, safeRedirect, type Connection, type ConnectionState, type OutboundRow } from './-koneksi'

// Server functions of "Koneksi asisten" and "Log asisten" (A6, design 82). pos-api answers the owner only; the
// connection itself is made on the provider's own page (through Composio), never here.

async function call(path: string, init?: RequestInit): Promise<Response | null> {
  return api(path, init).catch((e: unknown) => {
    if (isRedirect(e)) throw e
    return null
  })
}

async function failure(res: Response | null, fallback: string) {
  if (!res) return { ok: false as const, status: 0, message: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }
  const b = (await res.json().catch(() => null)) as { message?: unknown } | null
  return { ok: false as const, status: res.status, message: typeof b?.message === 'string' ? b.message : fallback }
}

export type Failure = { ok: false; status: number; message: string }

export const loadConnections = createServerFn().handler(
  async (): Promise<{ ok: true; connections: Connection[] } | Failure> => {
    const res = await call('/assistant/connections')
    if (!res?.ok) return failure(res, 'Koneksi belum bisa dimuat. Coba lagi.')
    return { ok: true, connections: parseConnections(await res.json().catch(() => null)) }
  },
)

const ID_RE = /^[a-z]{3,20}$/
const idOf = (v: unknown) => {
  if (typeof v !== 'string' || !ID_RE.test(v)) throw new Error('Koneksi tidak dikenal')
  return v
}

/** Hubungkan / Sambungkan ulang: the provider's sign-in page to go to. */
export const startConnection = createServerFn({ method: 'POST' })
  .validator((d: { id: string; callbackUrl: string }) => ({
    id: idOf(d?.id),
    callbackUrl: typeof d?.callbackUrl === 'string' ? d.callbackUrl.slice(0, 300) : '',
  }))
  .handler(async ({ data }): Promise<{ ok: true; url: string } | Failure> => {
    const res = await call(`/assistant/connections/${data.id}/connect`, {
      method: 'POST',
      body: JSON.stringify({ callbackUrl: data.callbackUrl }),
    })
    if (!res?.ok) return failure(res, 'Koneksi belum bisa dimulai. Coba lagi.')
    const url = safeRedirect(((await res.json().catch(() => null)) as { redirectUrl?: unknown } | null)?.redirectUrl)
    return url ? { ok: true, url } : { ok: false, status: 502, message: 'Halaman masuk penyedia tidak valid. Coba lagi.' }
  })

/** After the provider's page, or "Cek lagi": the connection's status read again from the provider. */
export const checkConnection = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => ({ id: idOf(d?.id) }))
  .handler(async ({ data }): Promise<{ ok: true; state: ConnectionState } | Failure> => {
    const res = await call(`/assistant/connections/${data.id}/refresh`, { method: 'POST' })
    if (!res?.ok) return failure(res, 'Status koneksi belum bisa dicek. Coba lagi.')
    const b = (await res.json().catch(() => null)) as { state?: unknown } | null
    return { ok: true, state: (typeof b?.state === 'string' ? b.state : 'pending') as ConnectionState }
  })

/** Putuskan: the provider's access is revoked; what was already sent stays where it went. */
export const endConnection = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => ({ id: idOf(d?.id) }))
  .handler(async ({ data }): Promise<{ ok: true } | Failure> => {
    const res = await call(`/assistant/connections/${data.id}`, { method: 'DELETE' })
    if (!res?.ok) return failure(res, 'Koneksi belum terputus. Coba lagi.')
    return { ok: true }
  })

export const loadOutbound = createServerFn()
  .validator((d: { page: number; perPage: number }) => ({
    page: Math.max(1, Math.floor(Number(d?.page) || 1)),
    perPage: Math.min(50, Math.max(1, Math.floor(Number(d?.perPage) || 20))),
  }))
  .handler(async ({ data }): Promise<{ ok: true; rows: OutboundRow[]; total: number } | Failure> => {
    const res = await call(`/assistant/outbound?page=${data.page}&perPage=${data.perPage}`)
    if (!res?.ok) return failure(res, 'Log asisten belum bisa dimuat. Coba lagi.')
    return { ok: true, ...parseOutbound(await res.json().catch(() => null)) }
  })
