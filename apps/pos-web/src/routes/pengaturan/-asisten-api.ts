import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import type { LogPage, LogRow } from './-log-helpers'

// Server functions of "Asisten UMKMall" (UMK-2171, design 64): the owner's switch for UMKMall's agent and what it did
// today. pos-api answers `/agent/access` to the owner only and `/audit-log` to `staff.manage`; the store is the session's.

export type AgentToday = { count: number; last: LogRow | null; timezone: string }
export type AgentStatus =
  | { ok: true; read: boolean; write: boolean; today: AgentToday | null }
  | { ok: false; status: number }

async function call(path: string, method = 'GET'): Promise<Response | null> {
  return api(path, { method }).catch((e: unknown) => {
    if (isRedirect(e)) throw e // session ended: go to sign-in
    return null
  })
}

/** The switch and today's actions. Today's part is null when the log cannot be read; the switch still works. */
export const loadAgentStatus = createServerFn().handler(async (): Promise<AgentStatus> => {
  const [access, log] = await Promise.all([call('/agent/access'), call('/audit-log?group=agent&days=1&page=1&perPage=1')])
  if (!access?.ok) return { ok: false, status: access?.status ?? 0 }
  const body = (await access.json().catch(() => null)) as { read?: unknown; write?: unknown } | null
  if (typeof body?.read !== 'boolean' || typeof body.write !== 'boolean') return { ok: false, status: 502 }
  const page = log?.ok ? ((await log.json().catch(() => null)) as LogPage | null) : null
  const today =
    page && Array.isArray(page.data) && typeof page.total === 'number'
      ? { count: page.total, last: page.data[0] ?? null, timezone: page.timezone }
      : null
  return { ok: true, read: body.read, write: body.write, today }
})

export type WriteAnswer = { ok: boolean; status: number; code?: string; message?: string }

/**
 * V3-06 "Mencatat": on with the owner's PIN (checked by pos-api every time, never kept here), off without one.
 * The PIN passes through and is never logged or stored.
 */
export const setAgentWrite = createServerFn({ method: 'POST' })
  .validator((d: { enabled: boolean; pin?: string }) => ({
    enabled: d.enabled === true,
    pin: typeof d.pin === 'string' ? d.pin.slice(0, 6) : undefined,
  }))
  .handler(async ({ data }): Promise<WriteAnswer> => {
    const body = data.enabled ? { enabled: true, pin: data.pin ?? '' } : { enabled: false }
    const res = await api('/agent/access/write', { method: 'PUT', body: JSON.stringify(body) }).catch((e: unknown) => {
      if (isRedirect(e)) throw e
      return null
    })
    if (!res) return { ok: false, status: 0 }
    if (res.ok) return { ok: true, status: res.status }
    const b = (await res.json().catch(() => null)) as { code?: unknown; message?: unknown } | null
    return {
      ok: false,
      status: res.status,
      code: typeof b?.code === 'string' ? b.code : undefined,
      message: typeof b?.message === 'string' ? b.message : undefined,
    }
  })

/** "Membaca": off ends every session the agent holds now and takes "Mencatat" with it; on lets it read again. */
export const setAgentAccess = createServerFn({ method: 'POST' })
  .validator((d: { enabled: boolean }) => ({ enabled: d.enabled === true }))
  .handler(async ({ data }): Promise<{ ok: boolean; status: number }> => {
    const res = await call(data.enabled ? '/agent/access/enable' : '/agent/access/revoke', 'POST')
    return { ok: Boolean(res?.ok), status: res?.status ?? 0 }
  })
