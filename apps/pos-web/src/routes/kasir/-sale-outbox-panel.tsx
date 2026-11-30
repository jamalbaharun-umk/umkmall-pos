import { useRouter } from '@tanstack/react-router'
import { Badge, Button } from '@umkmall/ui/primitives'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { Panel } from '@/components/page'
import { useActorId } from '@/components/shell'
import { notifySuccess } from '@/lib/feedback'
import { deviceStore } from '@/lib/outbox'
import { rupiah } from '@/components/pos-page'
import { createSale } from './-api'
import { saleOutbox, type QueuedSale } from './-sale-outbox'

/**
 * UMK-2133 (spike): sales saved on this device while there was no signal. They are sent by themselves when the till
 * opens and whenever the signal comes back, each under the key it was made with; a refused one stays with pos-api's
 * reason until the owner or cashier acts.
 */
export const SALE_OUTBOX_CHANGED = 'pos-sale-outbox-changed'

export function SaleOutboxPanel() {
  const router = useRouter()
  const actorId = useActorId()
  const [items, setItems] = useState<QueuedSale[]>([])
  const [busy, setBusy] = useState(false)
  const running = useRef(false)

  const flush = useCallback(async () => {
    const store = deviceStore()
    if (running.current || saleOutbox.read(store, actorId).length === 0) return setItems(saleOutbox.read(store, actorId))
    running.current = true
    setBusy(true)
    try {
      const r = await saleOutbox.flush(store, actorId, async (i) => {
        const res = await createSale({ data: { key: i.key, ...i.body } })
        return res.ok ? { ok: true } : { ok: false, status: res.status ?? 422, error: res.error }
      })
      setItems(r.left)
      if (r.sent > 0) {
        notifySuccess(`${r.sent} penjualan yang tertunda sudah terkirim`)
        await router.invalidate()
      }
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [router, actorId])

  useEffect(() => {
    void flush()
  }, [flush])
  useEffect(() => {
    const again = () => void flush()
    // `online`: the signal is back. The change event: the pay sheet just kept another sale on this device.
    window.addEventListener('online', again)
    window.addEventListener(SALE_OUTBOX_CHANGED, again)
    return () => {
      window.removeEventListener('online', again)
      window.removeEventListener(SALE_OUTBOX_CHANGED, again)
    }
  }, [flush])

  if (items.length === 0) return null
  return (
    <section aria-label="Penjualan belum terkirim">
      <Panel className="mb-4 flex flex-col gap-3 p-4">
        <div>
          <h2 className="font-semibold text-default-primary">Penjualan belum terkirim ({items.length})</h2>
          <p className="text-sm text-default-secondary">
            Disimpan di HP ini saat tidak ada sinyal. Dikirim otomatis begitu sinyal kembali. Belum masuk ke laporan dan stok.
          </p>
        </div>
        <ul className="divide-y divide-default-primary">
          {items.map((i) => (
            <li key={i.key} className="flex flex-col gap-2 py-2">
              <div className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block font-semibold text-default-primary">{i.label}</span>
                  <Badge color={i.error ? 'danger' : 'warning'}>{i.error ? 'Ditolak' : 'Menunggu sinyal'}</Badge>
                </span>
                <span className="whitespace-nowrap font-semibold text-default-primary">{rupiah(i.amount)}</span>
              </div>
              {i.error && (
                <>
                  <p role="alert" className="text-sm text-default-error">
                    {i.error}
                  </p>
                  <ActionRow align="start">
                    <Button
                      type="outline"
                      color="danger"
                      size="small"
                      width="auto"
                      onClick={() => {
                        saleOutbox.remove(deviceStore(), actorId, i.key)
                        setItems(saleOutbox.read(deviceStore(), actorId))
                      }}
                    >
                      Hapus
                    </Button>
                    <Button
                      type="outline"
                      color="primary"
                      size="small"
                      width="auto"
                      disabled={busy}
                      onClick={() => {
                        saleOutbox.clearError(deviceStore(), actorId, i.key)
                        void flush()
                      }}
                    >
                      Coba kirim lagi
                    </Button>
                  </ActionRow>
                </>
              )}
            </li>
          ))}
        </ul>
        {items.some((i) => !i.error) && (
          <ActionRow align="start">
            <Button type="outline" color="primary" size="small" width="auto" isLoading={busy} onClick={() => void flush()}>
              Kirim sekarang
            </Button>
          </ActionRow>
        )}
      </Panel>
    </section>
  )
}
