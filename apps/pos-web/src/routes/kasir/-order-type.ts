// UMK-2385 design 76: the order type at the till (Makan di sini, Bungkus, Ojol with its app), the table number or
// name, and the ojol order's code. pos-api checks every pair again and prices an ojol order with the ojol price.
import type { RestaurantSettings } from '../pengaturan/-restaurant'

export type OrderType = 'dine_in' | 'takeaway' | 'ojol'
export const OJOL_APPS = [
  { key: 'gofood', label: 'GoFood' },
  { key: 'grabfood', label: 'GrabFood' },
  { key: 'shopeefood', label: 'ShopeeFood' },
] as const
export type OjolApp = (typeof OJOL_APPS)[number]['key']

export const ORDER_TYPE_LABEL: Record<OrderType, string> = { dine_in: 'Makan di sini', takeaway: 'Bungkus', ojol: 'Ojol' }
export const MAX_TABLE_LABEL = 20
export const MAX_OJOL_REF = 40

export type OrderChoice = { type: OrderType | null; app: OjolApp | null; tableLabel: string; ojolRef: string }
export const NO_ORDER: OrderChoice = { type: null, app: null, tableLabel: '', ojolRef: '' }

/** What the till offers now, as pos-api's `offeredOrderTypes`: none while the mode or its order types are off. */
export function offeredTypes(s: RestaurantSettings): OrderType[] {
  if (!s.enabled || !s.orderTypes) return []
  return (['dine_in', 'takeaway', 'ojol'] as const).filter((t) =>
    t === 'dine_in' ? s.dineIn : t === 'takeaway' ? s.takeaway : s.ojol,
  )
}

/** A new order starts at the owner's starting type (or the first one offered); ojol waits for its app. */
export function startOrder(s: RestaurantSettings): OrderChoice {
  const offered = offeredTypes(s)
  if (offered.length === 0) return NO_ORDER
  const type = offered.includes(s.defaultOrderType) ? s.defaultOrderType : offered[0]
  return { ...NO_ORDER, type }
}

/** The order as the till holds it now: a type that was switched off since falls back to the start. */
export function currentOrder(o: OrderChoice, s: RestaurantSettings): OrderChoice {
  const offered = offeredTypes(s)
  if (offered.length === 0) return NO_ORDER
  return o.type && offered.includes(o.type) ? o : startOrder(s)
}

/** The three-way segment is shown only when there is a choice to make (design 76, "Kosong"). */
export const showsSegment = (s: RestaurantSettings) => offeredTypes(s).length > 1

/** Ojol needs its app before it can be paid: the sheet "Pesanan dari mana?" asks. */
export const needsApp = (o: OrderChoice) => o.type === 'ojol' && o.app === null

export const isOjol = (o: OrderChoice) => o.type === 'ojol' && o.app !== null

export const appLabel = (app: OjolApp | null) => OJOL_APPS.find((a) => a.key === app)?.label ?? ''

/** "Bungkus", "Ojol, GoFood". */
export function orderText(o: OrderChoice): string {
  if (!o.type) return ''
  return o.type === 'ojol' && o.app ? `Ojol, ${appLabel(o.app)}` : ORDER_TYPE_LABEL[o.type]
}

export type OrderFields = { orderType?: OrderType; ojolApp?: OjolApp; ojolRef?: string; tableLabel?: string }

/** The fields `POST /sales` and `/sales/quote` take; nothing while the store has no order types. */
export function orderFields(o: OrderChoice): OrderFields {
  if (!o.type) return {}
  const table = o.tableLabel.trim().slice(0, MAX_TABLE_LABEL)
  if (o.type === 'ojol') {
    const ref = o.ojolRef.trim().slice(0, MAX_OJOL_REF)
    return { orderType: 'ojol', ...(o.app ? { ojolApp: o.app } : {}), ...(ref ? { ojolRef: ref } : {}), ...(table ? { tableLabel: table } : {}) }
  }
  return { orderType: o.type, ...(table ? { tableLabel: table } : {}) }
}

/** What the quote depends on: only ojol changes prices, so typing a table number never asks pos-api again. */
export const priceSignature = (o: OrderChoice) => (o.type === 'ojol' ? 'ojol' : 'normal')
