// UMK-2385 design 75 screen 6 and design 76: what a restaurant receipt prints beyond the lines. The queue label is
// big under the store header, then the order type ("BUNGKUS", "OJOL, GOFOOD") and the table; under each line its
// paket items, its options ("+ Level 3", "+ Keju Rp3.000") and its note ("Catatan: tanpa bawang").
import { appLabel, ORDER_TYPE_LABEL, type OjolApp, type OrderType } from './-order-type'

export type ReceiptOrder = {
  queueLabel?: string | null
  orderType?: OrderType | null
  ojolApp?: OjolApp | null
  ojolRef?: string | null
  tableLabel?: string | null
}
export type ReceiptLineExtras = {
  options?: { groupName?: string; name: string; price: number }[]
  items?: { name: string; qty: number }[]
  note?: string | null
}

/** "BUNGKUS", "OJOL, GOFOOD"; empty for a sale without an order type. */
export function receiptOrderType(r: ReceiptOrder): string {
  if (!r.orderType) return ''
  const label = r.orderType === 'ojol' && r.ojolApp ? `Ojol, ${appLabel(r.ojolApp)}` : ORDER_TYPE_LABEL[r.orderType]
  return label.toUpperCase()
}

/** The rows under a line, in print order: paket items, then options (with their price when they cost extra), then the note. */
export function lineExtras(l: ReceiptLineExtras): { text: string; price?: number }[] {
  const rows: { text: string; price?: number }[] = []
  for (const it of l.items ?? []) rows.push({ text: it.qty > 1 ? `${it.qty}x ${it.name}` : it.name })
  for (const o of l.options ?? []) rows.push(o.price > 0 ? { text: `+ ${o.name}`, price: o.price } : { text: `+ ${o.name}` })
  const note = l.note?.trim()
  if (note) rows.push({ text: `Catatan: ${note}` })
  return rows
}
