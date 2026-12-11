import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import { refusalOf } from '@/lib/refusal'
import type { GroupInput, OptionGroup, OptionGroups } from './-menu-groups'

// UMK-2385 design 75: a product's menu choices. Reading is open to anyone at the till; saving needs catalog.manage
// (pos-api answers 403 otherwise). Actions answer { ok } or the refusal, with pos-api's field errors for the form.

export type Answer<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status: number; errors?: Record<string, string> }

async function call(path: string, init?: RequestInit): Promise<Response | null> {
  return api(path, init).catch((e: unknown) => {
    if (isRedirect(e)) throw e // session ended: go to sign-in
    return null
  })
}

async function answer<T>(res: Response | null): Promise<Answer<T>> {
  if (!res) return { ok: false, error: '', status: 0 }
  if (!res.ok) {
    const r = await refusalOf(res)
    return { ok: false, status: r.status ?? res.status, error: r.error, ...(r.errors ? { errors: r.errors } : {}) }
  }
  return { ok: true, data: (await res.json()) as T }
}

/** An action whose answer the screen does not read (it loads the groups again). */
async function done(res: Response | null): Promise<Answer<null>> {
  const r = await answer<unknown>(res)
  return r.ok ? { ok: true, data: null } : r
}

export const loadOptionGroups = createServerFn().handler(async () =>
  answer<OptionGroups>(await call('/catalog/option-groups')),
)

export const saveOptionGroup = createServerFn({ method: 'POST' })
  .validator((d: { id?: string; input: GroupInput }) => d)
  .handler(async ({ data }) =>
    answer<OptionGroup>(
      await call(data.id ? `/catalog/option-groups/${encodeURIComponent(data.id)}` : '/catalog/option-groups', {
        method: data.id ? 'PATCH' : 'POST',
        body: JSON.stringify(data.input),
      }),
    ),
  )

export const setProductGroups = createServerFn({ method: 'POST' })
  .validator((d: { productId: string; groupIds: string[] }) => d)
  .handler(async ({ data }) =>
    done(
      await call(`/catalog/products/${encodeURIComponent(data.productId)}/option-groups`, {
        method: 'PUT',
        body: JSON.stringify({ groupIds: data.groupIds }),
      }),
    ),
  )

// UMK-2385 design 77: a paket's fixed items; the list replaces the stored one (catalog.manage).
export const saveBundleItems = createServerFn({ method: 'POST' })
  .validator((d: { productId: string; items: { productId: string; qty: number }[] }) => d)
  .handler(async ({ data }) =>
    done(
      await call(`/catalog/products/${encodeURIComponent(data.productId)}/bundle-items`, {
        method: 'PUT',
        body: JSON.stringify({ items: data.items }),
      }),
    ),
  )
