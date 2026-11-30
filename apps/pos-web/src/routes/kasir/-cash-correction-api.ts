import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import { GENERIC_ERROR } from '@/lib/refusal'
import type { Failure } from './-cash-helpers'
import type { Approver } from './-void-helpers'
import type { ApproversAnswer } from './-void-api'
import type { CorrectionMark, CorrectionMode, CorrectionTargetType } from './-cash-correction'

// Server function for "Batalkan" / "Koreksi" of a drawer entry or a collector deposit (UMK-2173). pos-api checks every
// rule (open or closed shift, the owner's PIN above Rp100.000, the drawer and the store cash never below zero).

export type CorrectedEntry = {
  type: CorrectionTargetType
  id: string
  amount: number
  label: string
  correction: (Omit<CorrectionMark, 'targetLabel' | 'originalAmount'> & { lands: 'shift' | 'store_cash' }) | null
}

export type CorrectionResult = { ok: true; data: CorrectedEntry } | ({ ok: false; code?: string } & Failure)

const BASE: Record<CorrectionTargetType, string> = {
  manual_entry: '/shifts/cash-entries',
  collector_deposit: '/store-cash/deposits',
}

export type CorrectionRequest = {
  type: CorrectionTargetType
  id: string
  mode: CorrectionMode
  /** One key per attempt: a double tap or a retry after a lost answer records one correction. */
  key: string
  body: { amount?: number; reasonCode: string; note?: string; pin?: string; approverId?: string }
}

export const sendCorrection = createServerFn({ method: 'POST' })
  .validator((d: CorrectionRequest) => d)
  .handler(async ({ data }): Promise<CorrectionResult> => {
    const path = `${BASE[data.type]}/${encodeURIComponent(data.id)}/${data.mode === 'cancel' ? 'cancel' : 'correct'}`
    const res = await api(path, {
      method: 'POST',
      body: JSON.stringify(data.body),
      headers: { 'idempotency-key': data.key },
    }).catch((e: unknown) => {
      if (isRedirect(e)) throw e // session ended: go to sign-in
      return null
    })
    if (!res) return { ok: false, status: 0, error: '' }
    if (res.ok) return { ok: true, data: (await res.json()) as CorrectedEntry }
    const body = (await res.json().catch(() => ({}))) as { message?: unknown; errors?: unknown; code?: unknown }
    if (res.status >= 500 || typeof body.message !== 'string') return { ok: false, status: res.status, error: GENERIC_ERROR }
    return {
      ok: false,
      status: res.status,
      error: body.message,
      ...(body.errors && typeof body.errors === 'object' ? { errors: body.errors as Record<string, string> } : {}),
      // A stable upper-case code only (SHIFT_CLOSED, OWNER_PIN_REQUIRED, ...): shown small in the error dialog.
      ...(typeof body.code === 'string' && /^[A-Za-z0-9_]{2,40}$/.test(body.code) ? { code: body.code } : {}),
    }
  })

/** Who can approve a Koreksi (never the asking person; the owner sees themself). Never a PIN or a hash. */
export const loadCashApprovers = createServerFn().handler(async (): Promise<ApproversAnswer> => {
  const res = await api('/cash-corrections/approvers').catch(() => null)
  if (!res) return { ok: false, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }
  if (!res.ok) return { ok: false, error: GENERIC_ERROR }
  return { ok: true, approvers: (await res.json()) as Approver[] }
})
