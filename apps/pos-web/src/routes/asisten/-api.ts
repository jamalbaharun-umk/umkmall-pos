import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import { parseDraft, type Draft, type Quota } from './-assistant'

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
      writeEnabled: q.writeEnabled === true,
      availableCredits: Number(q.availableCredits) || 0,
      freeCreditsMonthly: Number(q.freeCreditsMonthly) || 0,
    },
  }
})

export type DraftResult =
  | { ok: true; draft: Draft }
  | { ok: false; status: number; code: string | null; message: string }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function draftCall(path: string, method: 'GET' | 'POST'): Promise<DraftResult> {
  const res = await api(path, { method }).catch((e: unknown) => {
    if (isRedirect(e)) throw e
    return null
  })
  if (!res) return { ok: false, status: 0, code: null, message: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }
  const body = (await res.json().catch(() => null)) as { code?: unknown; message?: unknown } | null
  if (res.ok) {
    const draft = parseDraft(body)
    if (draft) return { ok: true, draft }
    return { ok: false, status: 502, code: null, message: 'Jawaban POS tidak bisa dibaca. Coba lagi.' }
  }
  return {
    ok: false,
    status: res.status,
    code: typeof body?.code === 'string' ? body.code : null,
    message: typeof body?.message === 'string' ? body.message : 'Draf belum bisa diproses. Coba lagi.',
  }
}

const draftInput = (d: { id: string }) => {
  if (typeof d?.id !== 'string' || !UUID_RE.test(d.id)) throw new Error('Draf tidak valid')
  return { id: d.id }
}

/** Simpan (design 73, screen 5b): the one way a draft is written, with the asker's own session. */
export const saveDraft = createServerFn({ method: 'POST' })
  .validator(draftInput)
  .handler(({ data }) => draftCall(`/assistant/drafts/${data.id}/save`, 'POST'))

export const cancelDraft = createServerFn({ method: 'POST' })
  .validator(draftInput)
  .handler(({ data }) => draftCall(`/assistant/drafts/${data.id}/cancel`, 'POST'))

/** A draft's status now (a conversation opened from history may hold a draft saved since). */
export const loadDraft = createServerFn()
  .validator(draftInput)
  .handler(({ data }) => draftCall(`/assistant/drafts/${data.id}`, 'GET'))

/** The owner's "Mencatat" switch for Asisten POS. */
export const setAssistantWrite = createServerFn({ method: 'POST' })
  .validator((d: { on: boolean }) => ({ on: d?.on === true }))
  .handler(async ({ data }): Promise<{ ok: boolean; status: number }> => {
    const res = await api('/assistant/settings', {
      method: 'PUT',
      body: JSON.stringify({ writeEnabled: data.on }),
    }).catch((e: unknown) => {
      if (isRedirect(e)) throw e
      return null
    })
    return { ok: Boolean(res?.ok), status: res?.status ?? 0 }
  })
