import { isRedirect, redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import { connectTicket, dropConnectTicket, getSessionToken, keepConnectTicket, setReturnTo } from '@/lib/session.server'
import type { ConsentPreview } from './-consent'

// Plan 2026-12-13-001: the owner's side of "connect an AI app". pos-api checked the app and signed the request
// (the ticket); this page shows it to the owner and sends their answer. The ticket waits in a cookie while the owner
// signs in.

export type ConsentState =
  | { kind: 'ask'; preview: ConsentPreview }
  | { kind: 'error'; code: string }
  | { kind: 'none' }
  | { kind: 'not_owner' }
  | { kind: 'off' }
  | { kind: 'down' }

const TICKET = /^[A-Za-z0-9._-]{20,20000}$/

export const loadConsent = createServerFn()
  .validator((d: { t?: unknown; galat?: unknown }) => ({
    t: typeof d.t === 'string' && TICKET.test(d.t) ? d.t : undefined,
    galat: typeof d.galat === 'string' ? d.galat.slice(0, 60) : undefined,
  }))
  .handler(async ({ data }): Promise<ConsentState> => {
    if (data.galat) return { kind: 'error', code: data.galat }
    if (data.t) keepConnectTicket(data.t)
    const ticket = data.t ?? connectTicket()
    if (!ticket) return { kind: 'none' }
    // Signed out: the sign-in page, and back here after it.
    if (!getSessionToken()) {
      setReturnTo('hubungkan')
      throw redirect({ to: '/' })
    }
    const res = await api('/oauth/consent/preview', { method: 'POST', body: JSON.stringify({ ticket }) }).catch(
      (e: unknown) => {
        if (isRedirect(e)) {
          setReturnTo('hubungkan')
          throw e
        }
        return null
      },
    )
    if (!res) return { kind: 'down' }
    if (res.ok) return { kind: 'ask', preview: (await res.json()) as ConsentPreview }
    if (res.status === 403) {
      setReturnTo('hubungkan')
      return { kind: 'not_owner' }
    }
    if (res.status === 404) return { kind: 'off' }
    if (res.status === 410 || res.status === 422) {
      dropConnectTicket()
      return { kind: 'error', code: 'expired' }
    }
    return { kind: 'down' }
  })

export type AnswerResult = { ok: true; redirectTo: string } | { ok: false; status: number; message?: string; code?: string }

/** The owner's yes (writing with their PIN, which passes through and is never kept) or no. */
export const answerConsent = createServerFn({ method: 'POST' })
  .validator((d: { approve: boolean; write?: boolean; pin?: string }) => ({
    approve: d.approve === true,
    write: d.write === true,
    pin: typeof d.pin === 'string' ? d.pin.slice(0, 6) : undefined,
  }))
  .handler(async ({ data }): Promise<AnswerResult> => {
    const ticket = connectTicket()
    if (!ticket) return { ok: false, status: 410, code: 'ticket_expired' }
    const body = data.approve
      ? { ticket, write: data.write, ...(data.write && data.pin ? { pin: data.pin } : {}) }
      : { ticket }
    const res = await api(data.approve ? '/oauth/consent/approve' : '/oauth/consent/deny', {
      method: 'POST',
      body: JSON.stringify(body),
    }).catch((e: unknown) => {
      if (isRedirect(e)) throw e
      return null
    })
    if (!res) return { ok: false, status: 0 }
    const b = (await res.json().catch(() => null)) as { redirectTo?: unknown; message?: unknown; code?: unknown } | null
    if (res.ok && typeof b?.redirectTo === 'string') {
      dropConnectTicket()
      return { ok: true, redirectTo: b.redirectTo }
    }
    if (res.status === 410) dropConnectTicket()
    return {
      ok: false,
      status: res.status,
      message: typeof b?.message === 'string' ? b.message : undefined,
      code: typeof b?.code === 'string' ? b.code : undefined,
    }
  })
