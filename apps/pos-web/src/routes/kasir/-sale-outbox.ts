import { createOutbox, type OutboxRecord } from '../../lib/outbox'
import type { SaleInput } from './-api'

// UMK-2133 (spike): a cash, debit or kasbon sale rung up without signal waits on this device and is sent when the
// signal is back. It is sent under the Idempotency-Key the till made for it, so a sale whose answer was lost, or
// that is sent twice, is still one sale. pos-api prices it again when it arrives: a refusal (price changed, shift
// closed, stock gone, customer past the limit) stays in the list with its words and the owner decides.
// Online payments (QRIS, VA, link) are never queued: they need the signal to show the customer a code.

export type QueuedSale = OutboxRecord & {
  /** The request as the till built it, without its key and without an owner PIN (a PIN is never stored). */
  body: Omit<SaleInput, 'key' | 'ownerPin'>
  /** What the list shows: the payment method's name and the customer for a kasbon. */
  label: string
  /** What the customer owes, as the till showed it. The server's figure replaces it when sent. */
  amount: number
  /** The temporary receipt number ("T-3"): this device's own count, shown until pos-api gives the real one. */
  localNumber: number
  /** The lines for the temporary receipt: name and quantity as rung up (prices come from pos-api when sent). */
  lines: { name: string; qty: number }[]
  /** r8-05: the cash the customer handed over and the change, shown on the temporary receipt. */
  received?: number
  change?: number
}

const isQueuedSale = (x: unknown): x is QueuedSale =>
  !!x &&
  typeof (x as QueuedSale).label === 'string' &&
  typeof (x as QueuedSale).amount === 'number' &&
  typeof (x as QueuedSale).localNumber === 'number' &&
  Array.isArray((x as QueuedSale).lines) &&
  Array.isArray((x as QueuedSale).body?.lines) &&
  (x as QueuedSale).body.lines.length > 0

export const saleOutbox = createOutbox<QueuedSale>('pos.sale-outbox.v1', isQueuedSale)

/** co-05: said when a QR, VA or link sale gets no answer; "Terima tunai" follows it. */
export const ONLINE_NEEDS_SIGNAL = 'QRIS butuh sinyal. Terima tunai?'

/** r8-04: a kasbon past the limit that was kept with "PIN saat terkirim": it waits for the owner, it is not sent first. */
export const PIN_LATER_TEXT = 'Kasbon melewati batas utang. Menunggu PIN pemilik: ketik PIN di bawah untuk mengirim.'

/** Only cash, debit and kasbon wait for a signal; a method paid through a gateway needs it right now. */
export const canQueueSale = (kind: string | undefined) => kind === 'cash' || kind === 'debit' || kind === 'credit'

/** The sale the till had in hand, ready to keep: the PIN and the key stay out of the body. */
export function queuedSale(
  input: SaleInput,
  actorId: string,
  label: string,
  amount: number,
  extra: { localNumber: number; lines: QueuedSale['lines']; received?: number; change?: number },
  now = new Date(),
): QueuedSale {
  const { key, ownerPin: _pin, ...body } = input
  void _pin
  return { key, actorId, body, label, amount, ...extra, savedAt: now.toISOString() }
}

const SEQ_KEY = 'pos.sale-outbox.seq.v1'

/** The next temporary receipt number of this device: 1, 2, 3, ... Never reused, so two queued sales never share one. */
export function nextLocalNumber(store: Pick<Storage, 'getItem' | 'setItem'> | null): number {
  try {
    const next = (Number(store?.getItem(SEQ_KEY)) || 0) + 1
    store?.setItem(SEQ_KEY, String(next))
    return next
  } catch {
    return Date.now() % 100_000
  }
}

export const tempReceiptLabel = (n: number) => `T-${n}`

/** The toast after a queued sale was sent: names the temporary number and the real receipt it became. */
export function sentText(sent: { localNumber: number; number: number | null }[]): string {
  const named = sent.filter((s) => s.number !== null)
  if (named.length === 1) return `Struk ${tempReceiptLabel(named[0].localNumber)} sudah terkirim, sekarang Struk #${named[0].number}`
  return `${sent.length} penjualan yang tertunda sudah terkirim`
}

/** co-03: a kasbon pos-api refused for the customer's limit has three ways out; each makes a new request. */
export const refusedForLimit = (i: QueuedSale) => i.refusal?.maxAllowed !== undefined && i.body.memberId !== undefined

/** The kasbon part of a queued sale: what the customer still owes after the down payment. */
export const kasbonRest = (i: Pick<QueuedSale, 'amount' | 'body'>) => Math.max(i.amount - (i.body.paid ?? 0), 0)

/**
 * "Ubah jadi tunai": the same goods paid in cash, rounded up to the next Rp100 like the till does. pos-api prices it
 * again on arrival; a changed price refuses it with its words like any queued sale.
 */
export function asCashSale(i: QueuedSale, cashMethodId: string, key: string): QueuedSale {
  const { dueDays: _due, ...body } = i.body
  void _due
  const due = Math.ceil(i.amount / 100) * 100
  return { ...i, key, error: undefined, refusal: undefined, label: 'Tunai', body: { ...body, paymentMethodId: cashMethodId, paid: due } }
}

/** "Kurangi kasbon": a bigger down payment, so the kasbon fits what the customer may still owe (`maxAllowed`). */
export function withSmallerKasbon(i: QueuedSale, key: string): QueuedSale {
  const paid = Math.max(i.amount - (i.refusal?.maxAllowed ?? 0), 0)
  return { ...i, key, error: undefined, refusal: undefined, body: { ...i.body, paid } }
}

/** r8-06: said when "Kirim sekarang" finds no signal, so the button never looks dead. */
export const NO_SIGNAL_YET = 'Belum ada sinyal. Penjualan tetap tersimpan di HP dan dicoba lagi otomatis.'

/** What a pressed "Kirim sekarang" says after the run: nothing when something went through or nothing waits. */
export const manualFlushNote = (sent: number, waiting: number) => (sent === 0 && waiting > 0 ? NO_SIGNAL_YET : null)
