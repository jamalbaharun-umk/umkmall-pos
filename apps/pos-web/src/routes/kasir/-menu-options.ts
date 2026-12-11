// UMK-2385 design 75: the pure rules of menu options and line notes at the till. pos-api prices every option and
// checks every group again (POST /sales/quote, POST /sales); this only asks the cashier and words the cart.
import { rupiah } from '../../lib/rupiah'

export type MenuOption = { id: string; name: string; price: number; isActive: boolean }
export type MenuGroup = { id: string; name: string; minSelect: number; maxSelect: number; options: MenuOption[] }
/** `GET /catalog/option-groups`: every group, and each product's group ids in its own order. */
export type MenuOptions = { groups: MenuGroup[]; products: Record<string, string[]> }
/** What a cart line keeps of a choice: enough to show it and to send its id. */
export type ChosenOption = { id: string; name: string; price: number }

export const NO_MENU_OPTIONS: MenuOptions = { groups: [], products: {} }

/** A product's groups in its own order; none while the store's "Pilihan menu" is off. */
export function groupsOf(menu: MenuOptions, productId: string): MenuGroup[] {
  const ids = menu.products[productId] ?? []
  return ids.flatMap((id) => menu.groups.filter((g) => g.id === id))
}

/** "Level manis (wajib, pilih 1)", "Tambahan (sampai 3)", "Tambahan (boleh dilewati)". */
export function groupHint(g: MenuGroup): string {
  if (g.minSelect > 0) return g.minSelect === g.maxSelect ? `wajib, pilih ${g.maxSelect}` : `wajib, pilih ${g.minSelect} sampai ${g.maxSelect}`
  return g.maxSelect > 1 ? `sampai ${g.maxSelect}` : 'boleh dilewati'
}

/** The first group the choice does not satisfy, worded for the sheet ("Pilih level manis dulu."); null when all do. */
export function choiceError(groups: MenuGroup[], chosen: readonly string[]): { groupId: string; text: string } | null {
  for (const g of groups) {
    const n = g.options.filter((o) => chosen.includes(o.id)).length
    if (n < g.minSelect) return { groupId: g.id, text: `Pilih ${g.name.toLowerCase()} dulu.` }
    if (n > g.maxSelect) return { groupId: g.id, text: `${g.name} paling banyak ${g.maxSelect} pilihan.` }
  }
  return null
}

/** The chosen options in the groups' order, for the cart line and the request. */
export function chosenOptions(groups: MenuGroup[], chosen: readonly string[]): ChosenOption[] {
  return groups.flatMap((g) =>
    g.options.filter((o) => chosen.includes(o.id)).map((o) => ({ id: o.id, name: o.name, price: o.price })),
  )
}

export const optionsPrice = (options: readonly ChosenOption[] | undefined) =>
  (options ?? []).reduce((n, o) => n + o.price, 0)

/** "+Rp4.000", or "Rp0" for a free choice (the design shows both). */
export const optionPriceText = (price: number) => (price > 0 ? `+${rupiah(price)}` : rupiah(0))

/** Under a cart line: "Normal, Extra shot". */
export const optionsLine = (options: readonly ChosenOption[] | undefined) => (options ?? []).map((o) => o.name).join(', ')

/** Under a cart line: "Catatan: tanpa es". */
export const noteLine = (note: string | undefined) => (note?.trim() ? `Catatan: ${note.trim()}` : '')

/** The sheet's button: "Tambah ke keranjang Rp22.000" (one unit, list price plus the choices). */
export const addButtonText = (basePrice: number, options: readonly ChosenOption[]) =>
  `Tambah ke keranjang ${rupiah(basePrice + optionsPrice(options))}`

export const MAX_NOTE = 100
/** A note as the sale takes it: trimmed, at most 100 characters, empty = none. */
export const cleanNote = (note: string) => note.trim().slice(0, MAX_NOTE)

/** Design 77: a paket asks its slots even with Pilihan menu off (pos-api requires them); other menus only while it is on. */
export const asksGroups = (options: boolean, product: { type: string }) => options || product.type === 'bundle'
