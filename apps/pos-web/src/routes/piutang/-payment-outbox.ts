import { createOutbox, type OutboxRecord } from '../../lib/outbox'

// R9 r9-a5-03: a kasbon instalment taken without signal waits on this device and is sent when the signal is back,
// like a sale (the same outbox, its own storage). The Idempotency-Key made for the dialog goes with it, so a send that
// reached pos-api but lost its answer still records one payment.

export type QueuedPayment = OutboxRecord & {
  receivableId: string
  memberName: string
  amount: number
  paymentMethodId?: string
}

const valid = (x: unknown): x is QueuedPayment =>
  !!x &&
  typeof (x as QueuedPayment).receivableId === 'string' &&
  typeof (x as QueuedPayment).memberName === 'string' &&
  typeof (x as QueuedPayment).amount === 'number'

export const paymentOutbox = createOutbox<QueuedPayment>('pos.receivable-payment-outbox.v1', valid)

/** A payment was kept or removed on this device: the flusher runs. */
export const PAYMENT_OUTBOX_CHANGED = 'pos-payment-outbox-changed'
/** A flush finished: readers of the list read it again. */
export const PAYMENT_OUTBOX_FLUSHED = 'pos-payment-outbox-flushed'

export const SAVED_PAYMENT_TEXT = 'Tidak ada sinyal. Pembayaran disimpan di HP ini dan dikirim otomatis saat sinyal kembali.'

export const sentPaymentsText = (n: number) => (n === 1 ? '1 pembayaran kasbon terkirim' : `${n} pembayaran kasbon terkirim`)

/** What is still waiting for one kasbon, so its balance on screen is not mistaken for the final one. */
export const waitingForReceivable = (items: QueuedPayment[], receivableId: string) =>
  items.filter((i) => i.receivableId === receivableId)
