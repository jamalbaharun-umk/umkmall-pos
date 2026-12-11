// UMK-2385 design 77 screen 1: a paket's fixed items ("Nasi putih, Ayam goreng") and its choice slots ("Pilih
// minuman": Es teh, Teh hangat, Es jeruk +Rp2.000). A slot is an option group whose choices each name a menu item;
// the cashier picks one. pos-api checks every rule again (items, no paket inside a paket, two choices a slot).
import { formatMoneyInput, readMoney } from '../../../lib/money-input'
import { rupiah } from '../../../lib/rupiah'
import type { GroupInput, OptionGroup } from './-menu-groups'

export const MAX_BUNDLE_ITEMS = 10
export const MAX_SLOT_CHOICES = 10

export type ItemRow = { productId: string; name: string; qty: string }
export type SlotChoice = { productId: string; name: string; price: string }
export type SlotForm = { name: string; choices: SlotChoice[] }

export const emptySlot = (): SlotForm => ({ name: '', choices: [] })

/** The body for `PUT /catalog/products/:id/bundle-items`, or the first problem by row. */
export function itemsInput(rows: ItemRow[]): { ok: true; items: { productId: string; qty: number }[] } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {}
  const items = rows.map((r, i) => {
    const qty = Number(r.qty.trim())
    if (!/^\d+$/.test(r.qty.trim()) || qty < 1) errors[`items.${i}.qty`] = 'Jumlah minimal 1'
    else if (qty > 1000) errors[`items.${i}.qty`] = 'Jumlah maksimal 1.000'
    return { productId: r.productId, qty }
  })
  if (rows.length > MAX_BUNDLE_ITEMS) errors.items = `Maksimal ${MAX_BUNDLE_ITEMS} isi tetap`
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, items }
}

/** A slot as the till asks it: pick exactly one, required. Every choice names its menu item. */
export function slotInput(f: SlotForm): { ok: true; input: GroupInput } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {}
  if (!f.name.trim()) errors.name = 'Isi nama slot, contoh: Pilih minuman'
  if (f.choices.length < 2) errors.options = 'Isi minimal dua pilihan di tiap slot.'
  if (new Set(f.choices.map((c) => c.productId)).size !== f.choices.length) errors.options = 'Satu menu cukup sekali di slot ini.'
  const options = f.choices.map((c, i) => {
    const price = readMoney(c.price)
    if (!price.ok) errors[`options.${i}.price`] = price.error
    return { name: c.name, price: price.ok ? price.value : 0, isActive: true, productId: c.productId, productQty: 1 }
  })
  if (Object.keys(errors).length) return { ok: false, errors }
  return { ok: true, input: { name: f.name.trim(), minSelect: 1, maxSelect: 1, options } }
}

/** A group can be edited here only when every choice names a menu item (the slots this panel makes). */
export const isSlot = (g: OptionGroup) => g.options.length > 0 && g.options.every((o) => !!o.productId)

export function slotFormOf(g: OptionGroup): SlotForm {
  return {
    name: g.name,
    choices: g.options.map((o) => ({ productId: o.productId ?? '', name: o.name, price: o.price ? formatMoneyInput(String(o.price)) : '' })),
  }
}

/** "Es teh, Teh hangat, Es jeruk +Rp2.000". */
export const slotSummary = (g: OptionGroup) =>
  g.options.map((o) => (o.price > 0 ? `${o.name} +${rupiah(o.price)}` : o.name)).join(', ')
