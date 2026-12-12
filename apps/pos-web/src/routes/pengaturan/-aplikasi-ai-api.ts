import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'

// Plan 2026-12-13-001: the AI apps the owner connected through MCP (Claude, Codex, Hermes...), and cutting one off.

export type AppGrant = {
  id: string
  clientName: string
  clientHost: string
  write: boolean
  createdAt: string
  lastUsedAt: string | null
}
export type AppsState = { ok: true; data: AppGrant[]; mcpUrl: string | null } | { ok: false; status: number }

async function call(path: string, method = 'GET'): Promise<Response | null> {
  return api(path, { method }).catch((e: unknown) => {
    if (isRedirect(e)) throw e
    return null
  })
}

export const loadApps = createServerFn().handler(async (): Promise<AppsState> => {
  const res = await call('/oauth/grants')
  if (!res?.ok) return { ok: false, status: res?.status ?? 0 }
  const b = (await res.json().catch(() => null)) as { data?: unknown; on?: { mcpUrl?: unknown } | null } | null
  if (!Array.isArray(b?.data)) return { ok: false, status: 502 }
  return { ok: true, data: b.data as AppGrant[], mcpUrl: typeof b.on?.mcpUrl === 'string' ? b.on.mcpUrl : null }
})

export const revokeApp = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => ({ id: String(d.id).slice(0, 40) }))
  .handler(async ({ data }): Promise<{ ok: boolean; status: number }> => {
    const res = await call(`/oauth/grants/${encodeURIComponent(data.id)}/revoke`, 'POST')
    return { ok: Boolean(res?.ok), status: res?.status ?? 0 }
  })
