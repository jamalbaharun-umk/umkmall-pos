import { useRouter } from '@tanstack/react-router'
import { Alert, Button } from '@umkmall/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useActorId } from '@/components/shell'
import { notifySuccess } from '@/lib/feedback'
import { deviceStore } from '@/lib/outbox'
import { rupiah } from '../pelanggan/-ui'
import { payReceivable } from '../pelanggan/-api'
import {
  PAYMENT_OUTBOX_CHANGED,
  PAYMENT_OUTBOX_FLUSHED,
  paymentOutbox,
  sentPaymentsText,
  waitingForReceivable,
  type QueuedPayment,
} from './-payment-outbox'

/** Keeps the queued kasbon payments of the signed-in actor and sends them when the signal is back. */
export function usePaymentOutbox() {
  const router = useRouter()
  const actorId = useActorId()
  const [items, setItems] = useState<QueuedPayment[]>([])
  const running = useRef(false)

  const flush = useCallback(async () => {
    const store = deviceStore()
    if (running.current || paymentOutbox.read(store, actorId).length === 0) return setItems(paymentOutbox.read(store, actorId))
    running.current = true
    try {
      const r = await paymentOutbox.flush(store, actorId, async (i) => {
        const res = await payReceivable({
          data: { id: i.receivableId, key: i.key, amount: i.amount, paymentMethodId: i.paymentMethodId },
        })
        if (res.ok) return { ok: true }
        // A server that fails (5xx) has not refused the payment: keep it waiting and try again later.
        if ((res.status ?? 0) >= 500) return { ok: false, status: 0, error: '' }
        return { ok: false, status: res.status ?? 422, error: res.errors?.amount ?? res.errors?.paymentMethodId ?? res.error }
      })
      setItems(r.left)
      window.dispatchEvent(new Event(PAYMENT_OUTBOX_FLUSHED))
      if (r.sent > 0) {
        notifySuccess(sentPaymentsText(r.sent))
        await router.invalidate()
      }
    } finally {
      running.current = false
    }
  }, [router, actorId])

  useEffect(() => {
    void flush()
    const again = () => void flush()
    window.addEventListener('online', again)
    window.addEventListener(PAYMENT_OUTBOX_CHANGED, again)
    return () => {
      window.removeEventListener('online', again)
      window.removeEventListener(PAYMENT_OUTBOX_CHANGED, again)
    }
  }, [flush])

  return { items, actorId, flush }
}

/** Mounted once in the shell: a payment kept on a kasbon page is sent from wherever the signal returns. */
export function PaymentOutboxFlusher() {
  usePaymentOutbox()
  return null
}

/** The waiting list, read from the device and read again when it changes (the shell's flusher does the sending). */
function useQueuedPayments() {
  const actorId = useActorId()
  const [items, setItems] = useState<QueuedPayment[]>([])
  useEffect(() => {
    const read = () => setItems(paymentOutbox.read(deviceStore(), actorId))
    read()
    window.addEventListener(PAYMENT_OUTBOX_CHANGED, read)
    window.addEventListener(PAYMENT_OUTBOX_FLUSHED, read)
    return () => {
      window.removeEventListener(PAYMENT_OUTBOX_CHANGED, read)
      window.removeEventListener(PAYMENT_OUTBOX_FLUSHED, read)
    }
  }, [actorId])
  return { items, actorId }
}

/** Under a kasbon's title: the instalments of this kasbon that wait on this device. */
export function QueuedPayments({ receivableId }: { receivableId: string }) {
  const { items, actorId } = useQueuedPayments()
  const mine = waitingForReceivable(items, receivableId)
  if (mine.length === 0) return null
  return (
    <Alert variant="warning" size="small" role="status">
      <p className="font-semibold">Pembayaran belum terkirim</p>
      <ul className="mt-1 space-y-1">
        {mine.map((i) => (
          <li key={i.key} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              {rupiah(i.amount)}
              {i.error ? `: ditolak, ${i.error}` : ': dikirim otomatis saat sinyal kembali'}
            </span>
            {i.error && (
              <Button
                type="text"
                size="small"
                width="auto"
                onClick={() => {
                  paymentOutbox.clearError(deviceStore(), actorId, i.key)
                  window.dispatchEvent(new Event(PAYMENT_OUTBOX_CHANGED))
                }}
              >
                Coba lagi
              </Button>
            )}
            <Button
              type="text"
              size="small"
              width="auto"
              onClick={() => {
                paymentOutbox.remove(deviceStore(), actorId, i.key)
                window.dispatchEvent(new Event(PAYMENT_OUTBOX_CHANGED))
              }}
            >
              Hapus
            </Button>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs">Sisa kasbon di bawah belum memakai pembayaran ini.</p>
    </Alert>
  )
}
