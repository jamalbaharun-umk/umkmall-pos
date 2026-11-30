import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import { storeSession } from '@/lib/session.server'

// UMK-2121: the owner's first PIN or a forgotten PIN's reset asks for a code sent to WhatsApp right now. pos-api asks
// UMKMall; this relay passes the number and code on and keeps the fresh session pos-api answers. Neither is logged
// or kept here.

export type StepUpFailure = {
  ok: false
  status: number
  code?: string
  error?: string
  errors?: Record<string, string>
  retryAfter?: number
}

async function failure(res: Response | null): Promise<StepUpFailure> {
  if (!res) return { ok: false, status: 0 }
  const b = (await res.json().catch(() => ({}))) as Record<string, unknown>
  const retryAfter = Number(b.retryAfterSeconds ?? res.headers.get('retry-after'))
  return {
    ok: false,
    status: res.status,
    ...(typeof b.code === 'string' && { code: b.code }),
    ...(typeof b.message === 'string' && { error: b.message }),
    ...(b.errors && typeof b.errors === 'object' ? { errors: b.errors as Record<string, string> } : {}),
    ...(retryAfter > 0 && { retryAfter }),
  }
}

export const requestStepUpCode = createServerFn({ method: 'POST' })
  .validator((d: { phone: string }) => d)
  .handler(async ({ data }): Promise<{ ok: true; otpLength: number } | StepUpFailure> => {
    const res = await api('/auth/owner/step-up/request', { method: 'POST', body: JSON.stringify(data) }).catch(() => null)
    if (!res?.ok) return failure(res)
    const { otpLength } = (await res.json()) as { otpLength: number }
    return { ok: true, otpLength }
  })

export const verifyStepUpCode = createServerFn({ method: 'POST' })
  .validator((d: { phone: string; otp: string }) => d)
  .handler(async ({ data }): Promise<{ ok: true } | StepUpFailure> => {
    const res = await api('/auth/owner/step-up/verify', { method: 'POST', body: JSON.stringify(data) }).catch(() => null)
    if (!res?.ok) return failure(res)
    storeSession(await res.json())
    return { ok: true }
  })
