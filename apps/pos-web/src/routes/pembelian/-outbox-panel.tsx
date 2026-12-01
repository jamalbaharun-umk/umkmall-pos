import { useRouter } from '@tanstack/react-router'
import { Alert, Button } from '@umkmall/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useActorId } from '@/components/shell'
import { notifySuccess } from '@/lib/feedback'
import { deviceStore } from '@/lib/outbox'
import { rupiah } from '@/lib/rupiah'
import { saveReceived } from './-api'
import { PURCHASE_OUTBOX_CHANGED, PURCHASE_OUTBOX_FLUSHED, purchaseOutbox, sentPurchasesText, type QueuedPurchase } from './-outbox'

/** Mounted once in the shell: purchases kept without signal are sent from wherever the signal returns. */
export function PurchaseOutboxFlusher() {
  const router = useRouter()
  const actorId = useActorId()
  const running = useRef(false)

  const flush = useCallback(async () => {
    const store = deviceStore()
    if (running.current || purchaseOutbox.read(store, actorId).length === 0) return
    running.current = true
    try {
      const r = await purchaseOutbox.flush(store, actorId, async (i) => {
        const res = await saveReceived({ data: { key: i.key, body: i.body } })
        if (res.ok) return { ok: true }
        // A server that fails (5xx) has not refused the purchase: keep it waiting and try again later.
        if ((res.status ?? 0) >= 500) return { ok: false, status: 0, error: '' }
        return { ok: false, status: res.status ?? 422, error: res.error }
      })
      window.dispatchEvent(new Event(PURCHASE_OUTBOX_FLUSHED))
      if (r.sent > 0) {
        notifySuccess(sentPurchasesText(r.sent))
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
    window.addEventListener(PURCHASE_OUTBOX_CHANGED, again)
    return () => {
      window.removeEventListener('online', again)
      window.removeEventListener(PURCHASE_OUTBOX_CHANGED, again)
    }
  }, [flush])
  return null
}

/** The purchases waiting on this device, with what pos-api said about a refused one. */
export function QueuedPurchases() {
  const actorId = useActorId()
  const [items, setItems] = useState<QueuedPurchase[]>([])
  useEffect(() => {
    const read = () => setItems(purchaseOutbox.read(deviceStore(), actorId))
    read()
    window.addEventListener(PURCHASE_OUTBOX_CHANGED, read)
    window.addEventListener(PURCHASE_OUTBOX_FLUSHED, read)
    return () => {
      window.removeEventListener(PURCHASE_OUTBOX_CHANGED, read)
      window.removeEventListener(PURCHASE_OUTBOX_FLUSHED, read)
    }
  }, [actorId])
  if (items.length === 0) return null
  const changed = () => window.dispatchEvent(new Event(PURCHASE_OUTBOX_CHANGED))
  return (
    <Alert variant="warning" size="small" role="status">
      <p className="font-semibold">Pembelian belum terkirim ({items.length})</p>
      <ul className="mt-1 space-y-1">
        {items.map((i) => (
          <li key={i.key} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              {i.supplierName}, {rupiah(i.total)}
              {i.error ? `: ditolak, ${i.error}` : ': dikirim otomatis saat sinyal kembali'}
            </span>
            {i.error && (
              <Button
                type="text"
                size="small"
                width="auto"
                onClick={() => {
                  purchaseOutbox.clearError(deviceStore(), actorId, i.key)
                  changed()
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
                purchaseOutbox.remove(deviceStore(), actorId, i.key)
                changed()
              }}
            >
              Hapus
            </Button>
          </li>
        ))}
      </ul>
    </Alert>
  )
}
