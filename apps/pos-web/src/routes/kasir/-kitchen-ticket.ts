// UMK-2385 design 77 screens 4 to 6: a sale's kitchen tickets as pos-api builds them (one per station, no price), the
// lines each prints and which ones the device reports as printed. Pure parts, tested apart.

export type TicketEntry = { qty: number; name: string; details: string[]; options: string[]; note: string | null }
export type KitchenTicket = {
  stationId: string
  stationName: string
  receiptNumber: number | null
  queueLabel: string | null
  orderLabel: string | null
  ojolRef: string | null
  tableLabel: string | null
  cashier: string
  createdAt: string
  entries: TicketEntry[]
  printedAt: string | null
  cancelled: boolean
  voidPrintedAt: string | null
  needsVoidTicket: boolean
}
export type KitchenTickets = { enabled: boolean; tickets: KitchenTicket[] }

/** The lines under one entry: "2x Roti bakar", then "  Nasi putih, Ayam goreng", "  Normal, Extra shot", "  Catatan: ...". */
export function entryLines(e: TicketEntry): string[] {
  const out = [`${e.qty}x ${e.name}`]
  if (e.details.length) out.push(`  ${e.details.join(', ')}`)
  if (e.options.length) out.push(`  ${e.options.join(', ')}`)
  const note = e.note?.trim()
  if (note) out.push(`  Catatan: ${note}`)
  return out
}

/** The kind each ticket prints now: a voided sale prints "BATAL" only where the order ticket went to the kitchen. */
export function printKind(t: KitchenTicket): 'order' | 'void' | null {
  if (t.cancelled) return t.printedAt ? 'void' : null
  return 'order'
}

/** What the device reports after the print dialog: one call per ticket it printed. */
export const toMark = (ts: KitchenTicket[]) =>
  ts.flatMap((t) => {
    const kind = printKind(t)
    return kind ? [{ stationId: t.stationId, kind }] : []
  })

/** "Tercetak" once the order ticket (or, for a voided sale, its BATAL ticket) went out; else "Belum tercetak". */
export function printedState(t: KitchenTicket): boolean {
  return t.cancelled ? !!t.voidPrintedAt || !t.printedAt : !!t.printedAt
}
