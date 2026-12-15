import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import type { Benchmark, Region } from './-benchmark'

// G3a "Bandingkan tokoku": relays to pos-api's /benchmark routes.

export type Result = { ok: true } | { ok: false; error: string; status?: number; code?: string }

const ERRORS: Record<number, string> = {
  403: 'Hanya pemilik yang bisa mengatur ini.',
  422: 'Isi provinsi, kota dan kecamatan dengan benar.',
}

async function mutate(path: string, body?: Region): Promise<Result> {
  const res = await api(path, { method: 'POST', body: JSON.stringify(body ?? {}) })
  if (res.ok) return { ok: true }
  const json = (await res.json().catch(() => ({}))) as { message?: unknown; code?: unknown }
  if (res.status === 409 && typeof json.message === 'string')
    return { ok: false, status: 409, error: json.message, code: typeof json.code === 'string' ? json.code : undefined }
  return { ok: false, status: res.status, error: ERRORS[res.status] ?? 'Gagal menyimpan, coba lagi.' }
}

export const loadBenchmark = createServerFn().handler(async (): Promise<Benchmark> => {
  const res = await api('/benchmark')
  if (!res.ok) throw new Error(res.status === 403 ? 'Anda tidak punya izin untuk ini.' : 'Perbandingan belum bisa dimuat.')
  return (await res.json()) as Benchmark
})

export type Peers = { businessType: string | null; level: 'district' | 'city' | 'province' | null; count: number | null }

/** How many stores of the same kind already compare in a region; null when it cannot be read. */
export const loadPeers = createServerFn()
  .validator((d: Region) => d)
  .handler(async ({ data }): Promise<Peers | null> => {
    const res = await api(`/benchmark/peers?${new URLSearchParams(data)}`).catch(() => null)
    if (!res?.ok) return null
    return (await res.json()) as Peers
  })

export const joinBenchmark = createServerFn({ method: 'POST' })
  .validator((d: Region) => d)
  .handler(({ data }) => mutate('/benchmark/join', data))

export const leaveBenchmark = createServerFn({ method: 'POST' }).handler(() => mutate('/benchmark/leave'))
