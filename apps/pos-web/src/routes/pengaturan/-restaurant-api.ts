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

// UMK-2385 design 77: Pengaturan > Tiket dapur. Stations route categories to a ticket; `catalog.manage` changes them.
export type StationCategory = { id: string; name: string }
export type KitchenStation = { id: string; name: string; categories: StationCategory[] }
export type KitchenStations = { stations: KitchenStation[]; unroutedCategories: StationCategory[] }
export type StationInput = { name: string; categoryIds: string[] }

export const loadStations = createServerFn().handler(async () =>
  answer<KitchenStations>(await call('/kitchen/stations')),
)

/** A station change answers the whole list again; a refusal keeps pos-api's field messages for the form. */
export type StationAnswer =
  | { ok: true; data: KitchenStations }
  | { ok: false; error: string; status: number; errors?: Record<string, string> }

async function stationAnswer(res: Response | null): Promise<StationAnswer> {
  if (!res) return { ok: false, error: '', status: 0 }
  if (!res.ok) {
    const r = await refusalOf(res)
    return { ok: false, status: res.status, error: r.error, errors: r.errors }
  }
  return { ok: true, data: (await res.json()) as KitchenStations }
}

export const saveStation = createServerFn({ method: 'POST' })
  .validator((d: { id?: string; input: StationInput }) => d)
  .handler(async ({ data }) =>
    stationAnswer(
      await call(data.id ? `/kitchen/stations/${encodeURIComponent(data.id)}` : '/kitchen/stations', {
        method: data.id ? 'PATCH' : 'POST',
        body: JSON.stringify(data.input),
      }),
    ),
  )

export const deleteStation = createServerFn({ method: 'POST' })
  .validator((id: string) => id)
  .handler(async ({ data }) => stationAnswer(await call(`/kitchen/stations/${encodeURIComponent(data)}`, { method: 'DELETE' })))

/** Design 78: a test print succeeded on this device; the dashboard's "Hubungkan printer" step is done. */
export const markPrinterReady = createServerFn({ method: 'POST' }).handler(async () => {
  const res = await call('/restaurant/setup/printer', { method: 'POST' })
  return !!res?.ok
})

/**
 * Design 78 screen 1: where the Android app is downloaded and its newest version. Both come from pos-web's
 * environment (`POS_ANDROID_APP_URL`, `POS_ANDROID_APP_VERSION`); without a URL the page says the app is not out yet.
 */
export const loadAppDownload = createServerFn().handler(async (): Promise<{ url: string | null; version: string | null }> => {
  const url = process.env.POS_ANDROID_APP_URL?.trim()
  const version = process.env.POS_ANDROID_APP_VERSION?.trim()
  return { url: url && /^https?:\/\//.test(url) ? url : null, version: version || null }
})
