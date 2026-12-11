import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import { refusalOf } from '@/lib/refusal'
import type { RestaurantSettings, RestaurantSetup } from './-restaurant'

// UMK-2385 design 74: Mode restoran's switches (the owner changes them, pos-api answers 403 to anyone else), the
// business type Mulai saves, and the dashboard card. Actions answer { ok } or the refusal for the error dialog.

export type Answer<T> = { ok: true; data: T } | { ok: false; error: string; status: number }

async function call(path: string, init?: RequestInit): Promise<Response | null> {
  return api(path, init).catch((e: unknown) => {
    if (isRedirect(e)) throw e // session ended: go to sign-in
    return null
  })
}

async function answer<T>(res: Response | null): Promise<Answer<T>> {
  if (!res) return { ok: false, error: '', status: 0 }
  if (!res.ok) return { ok: false, status: res.status, error: (await refusalOf(res)).error }
  return { ok: true, data: (await res.json()) as T }
}

export const loadRestaurant = createServerFn().handler(async () =>
  answer<RestaurantSettings>(await call('/restaurant/settings')),
)

export const saveRestaurant = createServerFn({ method: 'POST' })
  .validator((d: Partial<RestaurantSettings>) => d)
  .handler(async ({ data }) =>
    answer<RestaurantSettings>(await call('/restaurant/settings', { method: 'PUT', body: JSON.stringify(data) })),
  )

export const loadRestaurantSetup = createServerFn().handler(async () =>
  answer<RestaurantSetup>(await call('/restaurant/setup')),
)

export type BusinessTypeAnswer = { businessType: string; restaurantSuggested: boolean }

export const saveBusinessType = createServerFn({ method: 'POST' })
  .validator((businessType: string) => businessType.slice(0, 40))
  .handler(async ({ data }) =>
    answer<BusinessTypeAnswer>(
      await call('/store/profile/business-type', { method: 'PUT', body: JSON.stringify({ businessType: data }) }),
    ),
  )

/** Mulai asks the business question only while the store has none saved. Null when it cannot be read. */
export const loadBusinessType = createServerFn().handler(async (): Promise<string | null> => {
  const res = await call('/store/profile')
  if (!res?.ok) return null
  const body = (await res.json().catch(() => null)) as { businessType?: unknown } | null
  return typeof body?.businessType === 'string' ? body.businessType : ''
})
