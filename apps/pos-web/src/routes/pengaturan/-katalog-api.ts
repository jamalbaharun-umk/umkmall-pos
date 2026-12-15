import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import { refusalOf } from '@/lib/refusal'

// G2b "Katalog online" (plan 2026-12-15-006, design 88b): the owner's page settings (pos-api answers 403 to anyone
// else).

export type CatalogSettings = {
  enabled: boolean
  slug: string | null
  waPhone: string | null
  delivery: boolean
  showOutOfStock: boolean
  readyProducts: number
}
export type SettingsInput = Pick<CatalogSettings, 'enabled' | 'waPhone' | 'delivery' | 'showOutOfStock'>

export type Answer<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status: number; errors?: Record<string, string> }

async function call(path: string, init?: RequestInit): Promise<Response | null> {
  return api(path, init).catch((e: unknown) => {
    if (isRedirect(e)) throw e
    return null
  })
}

async function answer<T>(res: Response | null): Promise<Answer<T>> {
  if (!res) return { ok: false, error: '', status: 0 }
  if (!res.ok) {
    const r = await refusalOf(res)
    return { ok: false, status: res.status, error: r.error, ...(r.errors ? { errors: r.errors } : {}) }
  }
  return { ok: true, data: (await res.json()) as T }
}

export const loadCatalogSettings = createServerFn().handler(async () =>
  answer<CatalogSettings>(await call('/catalog-online/settings')),
)

export const saveCatalogSettings = createServerFn({ method: 'POST' })
  .validator((d: SettingsInput) => d)
  .handler(async ({ data }) =>
    answer<CatalogSettings>(await call('/catalog-online/settings', { method: 'PUT', body: JSON.stringify(data) })),
  )
