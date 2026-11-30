import { useRouter } from '@tanstack/react-router'
import { Badge, Button } from '@umkmall/ui/primitives'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { Panel } from '@/components/page'
import { useActorId } from '@/components/shell'
import { notifySuccess } from '@/lib/feedback'
import { createExpense } from './-api'
import { rupiah } from './-helpers'
import { clearError, deviceStore, flushOutbox, readOutbox, removeFromOutbox, type OutboxItem } from './-outbox'

/**
 * F7-07, a7-11: expenses saved on this phone while there was no signal. They are sent by themselves when the page
 * opens and whenever the signal comes back; a refused one stays with pos-api's reason until the owner acts.
 */
export function OutboxPanel({ version = 0 }: { version?: number }) {
  const router = useRouter()
  const actorId = useActorId()
  const [items, setItems] = useState<OutboxItem[]>([])
  const [busy, setBusy] = useState(false)
  const running = useRef(false)

  const flush = useCallback(async () => {
    const store = deviceStore()
    if (running.current || readOutbox(store, actorId).length === 0) return setItems(readOutbox(store, actorId))
    running.current = true
    setBusy(true)
    try {
      const r = await flushOutbox(store, actorId, async (i) => {
        const res = await createExpense({ data: { key: i.key, body: i.body } })
        return res.ok ? { ok: true } : { ok: false, status: res.status ?? 422, error: res.error }
      })
      setItems(r.left)
      if (r.sent > 0) {
        notifySuccess(`${r.sent} pengeluaran yang tertunda sudah terkirim`)
        await router.invalidate()
      }
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [router, actorId])

  // `version` changes when the form just kept another expense on the phone: read the list again.
  useEffect(() => {
    void flush()
  }, [flush, version])
  useEffect(() => {
    const again = () => void flush()
    window.addEventListener('online', again)
    return () => window.removeEventListener('online', again)
  }, [flush])

  if (items.length === 0) return null
  return (
    <section aria-label="Belum terkirim">
      <Panel className="flex flex-col gap-3 p-4">
        <div>
          <h2 className="font-semibold text-default-primary">Belum terkirim ({items.length})</h2>
          <p className="text-sm text-default-secondary">
            Disimpan di HP ini saat tidak ada sinyal. Dikirim otomatis begitu sinyal kembali. Belum masuk ke total di bawah.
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
                <span className="whitespace-nowrap font-semibold text-default-error">{rupiah(-i.body.amount)}</span>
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
                        removeFromOutbox(deviceStore(), actorId, i.key)
                        setItems(readOutbox(deviceStore(), actorId))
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
                        clearError(deviceStore(), actorId, i.key)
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
