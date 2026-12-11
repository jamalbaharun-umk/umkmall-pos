import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import type { RestaurantSettings } from '../pengaturan/-restaurant'
import type { MenuOptions } from './-menu-options'

// UMK-2385: what the till needs of Mode restoran: its switches and every menu choice (both helper routes). Null when
// pos-api cannot be reached; the till then keeps the copy it had.

export type TillResto = { settings: RestaurantSettings; menu: MenuOptions }

async function read<T>(path: string): Promise<T | null> {
  const res = await api(path).catch((e: unknown) => {
    if (isRedirect(e)) throw e
    return null
  })
  if (!res?.ok) return null
  return ((await res.json().catch(() => null)) as T | null) ?? null
}

export const loadTillResto = createServerFn().handler(async (): Promise<TillResto | null> => {
  const [settings, menu] = await Promise.all([
    read<RestaurantSettings>('/restaurant/settings'),
    read<MenuOptions>('/catalog/option-groups'),
  ])
  if (!settings || !menu || !Array.isArray(menu.groups)) return null
  return { settings, menu: { groups: menu.groups, products: menu.products ?? {} } }
})

// UMK-2385 design 77 screen 2: the paket's fixed items, named under its title in the choices sheet ("Nasi putih,
// Ayam goreng"). Null without signal: the sheet then shows the slots alone.
export type BundleItem = { productId: string; name: string; qty: number }
export const loadBundleItems = createServerFn()
  .validator((productId: string) => productId)
  .handler(async ({ data }): Promise<BundleItem[] | null> => {
    const r = await read<{ items: BundleItem[] }>(`/catalog/products/${encodeURIComponent(data)}/bundle-items`)
    return r && Array.isArray(r.items) ? r.items : null
  })

/** "Nasi putih, 2 Ayam goreng". */
export const bundleItemsText = (items: readonly BundleItem[]) =>
  items.map((x) => (x.qty > 1 ? `${x.qty} ${x.name}` : x.name)).join(', ')
