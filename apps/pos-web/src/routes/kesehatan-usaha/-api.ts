import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import { periodOf, type Health, type HealthPeriod, type HealthProducts } from '@/lib/business-health'
import { perPageFor } from '@/lib/paging.server'
import { refusalOf } from '@/lib/refusal'
import { REPORT_FORBIDDEN, type Result } from '../laporan/-api'

// "Kesehatan usaha" (design 72): pos-api computes every figure and status; these only relay.

const OFFLINE = 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.'

async function load<T>(path: string): Promise<Result<T>> {
  const res = await api(path).catch((e: unknown) => {
    if (isRedirect(e)) throw e
    return null
  })
  if (!res) return { ok: false, status: 0, error: OFFLINE }
  if (res.status === 403) return { ok: false, status: 403, error: REPORT_FORBIDDEN }
  if (!res.ok) return { ok: false, status: res.status, error: 'Rapor belum bisa dimuat, coba lagi.' }
  return { ok: true, data: (await res.json()) as T }
}

/** The page: the report for the period and one page of the product table. */
export const loadHealthPage = createServerFn()
  .validator((d: { period: HealthPeriod; page?: number; perPage?: number }) => ({
    period: periodOf(d.period),
    page: d.page && d.page > 0 ? Math.floor(d.page) : 1,
    perPage: d.perPage,
  }))
  .handler(async ({ data }): Promise<Result<{ health: Health; products: HealthProducts | null }>> => {
    const q = new URLSearchParams({ months: data.period })
    const pq = new URLSearchParams({ months: data.period, page: String(data.page), perPage: String(perPageFor(data.perPage)) })
    const [health, products] = await Promise.all([
      load<Health>(`/reports/business-health?${q}`),
      load<HealthProducts>(`/reports/business-health/products?${pq}`),
    ])
    if (!health.ok) return health
    // The table failing alone keeps the rest of the page; it says so in its own place.
    return { ok: true, data: { health: health.data, products: products.ok ? products.data : null } }
  })

/** The dashboard card: the same statuses and sentences, without the monthly rows. */
export const loadHealthSummary = createServerFn().handler(() => load<Health>('/reports/business-health/summary'))

/** Pengaturan toko, "Hari tutup mingguan" (owner only; pos-api refuses anyone else). */
export const loadClosedDays = createServerFn().handler(async () => {
  const r = await load<{ closedWeekdays: number[] }>('/reports/business-health/closed-days')
  return r.ok ? { ok: true as const, closedWeekdays: r.data.closedWeekdays } : r
})

export const saveClosedDays = createServerFn({ method: 'POST' })
  .validator((d: { closedWeekdays: number[] }) => ({
    closedWeekdays: [...new Set(d.closedWeekdays.filter((n) => Number.isInteger(n) && n >= 1 && n <= 7))],
  }))
  .handler(async ({ data }): Promise<{ error?: string; errors?: Record<string, string>; status?: number }> => {
    const res = await api('/reports/business-health/closed-days', { method: 'PUT', body: JSON.stringify(data) }).catch(
      (e: unknown) => {
        if (isRedirect(e)) throw e
        return null
      },
    )
    if (!res) return { error: OFFLINE, status: 0 }
    return res.ok ? {} : refusalOf(res)
  })
