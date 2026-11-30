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
}

const isQueuedSale = (x: unknown): x is QueuedSale =>
  !!x &&
  typeof (x as QueuedSale).label === 'string' &&
  typeof (x as QueuedSale).amount === 'number' &&
  Array.isArray((x as QueuedSale).body?.lines) &&
  (x as QueuedSale).body.lines.length > 0

export const saleOutbox = createOutbox<QueuedSale>('pos.sale-outbox.v1', isQueuedSale)

/** Only cash, debit and kasbon wait for a signal; a method paid through a gateway needs it right now. */
export const canQueueSale = (kind: string | undefined) => kind === 'cash' || kind === 'debit' || kind === 'credit'

/** The sale the till had in hand, ready to keep: the PIN and the key stay out of the body. */
export function queuedSale(input: SaleInput, actorId: string, label: string, amount: number, now = new Date()): QueuedSale {
  const { key, ownerPin: _pin, ...body } = input
  void _pin
  return { key, actorId, body, label, amount, savedAt: now.toISOString() }
}
