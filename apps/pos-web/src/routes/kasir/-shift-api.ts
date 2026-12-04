import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import type { PageSearch } from '@/lib/paging'
import { pageParams } from '@/lib/paging.server'
import type { Shift } from './-api'
import type { LedgerEntry } from './-shift-helpers'

// Server functions for the shift history and the cash ledger screens (UMK-1963). pos-api computes every figure.

export type ShiftRow = Shift & { actorId: string; actorKind: 'owner' | 'cashier'; actorName?: string }
export type ShiftDetail = Shift & { cashEntries: LedgerEntry[] }
export type ShiftPage = { data: ShiftRow[]; total: number; page: number; perPage: number }

async function load<T>(path: string): Promise<T> {
  const res = await api(path)
  if (!res.ok) throw new Error(res.status === 404 ? 'Sesi kasir tidak ditemukan.' : 'Gagal memuat data sesi kasir.')
  return (await res.json()) as T
}

/** One page of shifts: the actor's own, or the store's for `reports.view` (pos-api scopes it). */
export const loadShifts = createServerFn()
  .validator((d: PageSearch) => d)
  .handler(({ data }) => load<ShiftPage>(`/shifts?${pageParams(data.page, data.perPage)}`))

/** One shift with its cash in/out entries (pos-api: 404 for a shift the actor may not see). */
export const loadShift = createServerFn()
  .validator((id: string) => id)
  .handler(({ data }) => load<ShiftDetail>(`/shifts/${encodeURIComponent(data)}`))
