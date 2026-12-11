import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import type { Quota } from './-assistant'

export type QuotaResult = { ok: true; quota: Quota } | { ok: false; status: number; error: string }

/** Sisa kuota (design 73): read before the screen opens and again after every answer. */
export const loadQuota = createServerFn().handler(async (): Promise<QuotaResult> => {
  const res = await api('/assistant/quota').catch((e: unknown) => {
    if (isRedirect(e)) throw e
    return null
  })
  if (!res) return { ok: false, status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }
  if (res.status === 403) return { ok: false, status: 403, error: 'Asisten tidak tersedia untuk akun ini.' }
  if (!res.ok) return { ok: false, status: res.status, error: 'Sisa kuota belum bisa dimuat, coba lagi.' }
  const q = (await res.json()) as Partial<Quota>
  return {
    ok: true,
    quota: {
      enabled: q.enabled === true,
      availableCredits: Number(q.availableCredits) || 0,
      freeCreditsMonthly: Number(q.freeCreditsMonthly) || 0,
    },
  }
})
