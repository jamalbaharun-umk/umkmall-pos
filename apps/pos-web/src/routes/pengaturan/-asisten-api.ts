import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import type { LogPage, LogRow } from './-log-helpers'

// Server functions of "Asisten UMKMall" (UMK-2171, design 64): the owner's switch for UMKMall's agent and what it did
// today. pos-api answers `/agent/access` to the owner only and `/audit-log` to `staff.manage`; the store is the session's.

export type AgentToday = { count: number; last: LogRow | null; timezone: string }
export type AgentStatus =
  | { ok: true; enabled: boolean; today: AgentToday | null }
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
  const body = (await access.json().catch(() => null)) as { enabled?: unknown } | null
  if (typeof body?.enabled !== 'boolean') return { ok: false, status: 502 }
  const page = log?.ok ? ((await log.json().catch(() => null)) as LogPage | null) : null
  const today =
    page && Array.isArray(page.data) && typeof page.total === 'number'
      ? { count: page.total, last: page.data[0] ?? null, timezone: page.timezone }
      : null
  return { ok: true, enabled: body.enabled, today }
})

/** Turns the agent off (every session it holds ends now) or on again. */
export const setAgentAccess = createServerFn({ method: 'POST' })
  .validator((d: { enabled: boolean }) => ({ enabled: d.enabled === true }))
  .handler(async ({ data }): Promise<{ ok: boolean; status: number }> => {
    const res = await call(data.enabled ? '/agent/access/enable' : '/agent/access/revoke', 'POST')
    return { ok: Boolean(res?.ok), status: res?.status ?? 0 }
  })
