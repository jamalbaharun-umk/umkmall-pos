import { createOutbox, type OutboxRecord } from '../../lib/outbox'

// R10 a7-02: a purchase whose goods arrived ("Simpan, barang masuk") made without signal waits on this device and is
// sent when the signal is back, like an expense or a kasbon payment. The form's Idempotency-Key goes with it, so a
// send that reached pos-api but lost its answer still records one purchase (and one payment).

export type QueuedPurchase = OutboxRecord & {
  /** The body of `POST /purchasing/orders/received`, exactly as the form built it. */
  body: Record<string, unknown>
  supplierName: string
  total: number
}

const valid = (x: unknown): x is QueuedPurchase =>
  !!x &&
  typeof (x as QueuedPurchase).body === 'object' &&
  (x as QueuedPurchase).body !== null &&
  typeof (x as QueuedPurchase).supplierName === 'string' &&
  typeof (x as QueuedPurchase).total === 'number'

export const purchaseOutbox = createOutbox<QueuedPurchase>('pos.purchase-outbox.v1', valid)

/** A purchase was kept or removed on this device: the flusher runs. */
export const PURCHASE_OUTBOX_CHANGED = 'pos-purchase-outbox-changed'
/** A flush finished: readers of the list read it again. */
export const PURCHASE_OUTBOX_FLUSHED = 'pos-purchase-outbox-flushed'

export const SAVED_PURCHASE_TEXT = 'Tidak ada sinyal. Pembelian disimpan di HP ini dan dikirim otomatis saat sinyal kembali.'

export const sentPurchasesText = (n: number) => (n === 1 ? '1 pembelian terkirim' : `${n} pembelian terkirim`)

/** The note shown on the form while there is no signal: only "barang masuk" waits on the device. */
export const OFFLINE_PURCHASE_NOTE =
  'Tidak ada sinyal. Pembelian yang barangnya sudah datang tetap bisa disimpan: disimpan di HP ini dan dikirim otomatis saat sinyal kembali. "Simpan, barang belum datang" perlu sinyal.'
