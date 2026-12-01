import { Link, useRouter } from '@tanstack/react-router'
import { Alert, Badge, Button } from '@umkmall/ui/primitives'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { Panel } from '@/components/page'
import { rupiah } from '@/components/pos-page'
import { useActorId } from '@/components/shell'
import { notifySuccess } from '@/lib/feedback'
import { deviceStore } from '@/lib/outbox'
import { createSale } from './-api'
import { saleOutbox, sentText, tempReceiptLabel, type QueuedSale } from './-sale-outbox'

export const SALE_OUTBOX_CHANGED = 'pos-sale-outbox-changed'

/**
 * UMK-2133: the sales kept on this device while there was no signal, for this login. They are sent by themselves when
 * a screen that shows them opens, whenever the signal comes back and after a new one is kept, each under the key it
 * was made with. `flush` is also the "Kirim sekarang" button.
 */
export function useSaleOutbox() {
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
      const sent: { localNumber: number; number: number | null }[] = []
      const r = await saleOutbox.flush(store, actorId, async (i) => {
        const res = await createSale({ data: { key: i.key, ...i.body } })
        if (!res.ok) return { ok: false, status: res.status ?? 422, error: res.error }
        sent.push({ localNumber: i.localNumber, number: res.data.number ?? null })
        return { ok: true }
      })
      setItems(r.left)
      if (r.sent > 0) {
        notifySuccess(sentText(sent))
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

  const refresh = useCallback(() => setItems(saleOutbox.read(deviceStore(), actorId)), [actorId])
  return { items, busy, flush, refresh, actorId }
}

/** The small badge for the dashboard and the reports: those figures do not count the sales still on this device. */
export function QueuedSalesBadge() {
  const { items } = useSaleOutbox()
  if (items.length === 0) return null
  return (
    <Alert variant="info" size="small" role="status" className="print:hidden">
      {items.length} penjualan belum terkirim dari HP ini. Belum masuk ke angka di sini; masuk setelah terkirim.
    </Alert>
  )
}

/**
 * The shift does not close while this device still holds sales: they belong to the shift that is open now. A refused
 * sale is skipped by the send, so "Kirim sekarang" cannot clear it: the guard names it and sends the cashier to the
 * till, where Hapus and Coba kirim lagi live.
 */
export function QueuedSalesGuard({ outbox }: { outbox: ReturnType<typeof useSaleOutbox> }) {
  const { items, busy, flush } = outbox
  if (items.length === 0) return null
  const refused = items.filter((i) => i.error).length
  const waiting = items.length - refused
  return (
    <Alert variant="warning" size="small" role="alert">
      {waiting > 0 && <p>Masih ada {waiting} penjualan belum terkirim di HP ini. Kirim dulu supaya masuk ke kasir ini.</p>}
      {refused > 0 && (
        <p>
          {refused} penjualan ditolak dan belum tercatat. Buka halaman kasir untuk mencoba kirim lagi atau menghapusnya.
        </p>
      )}
      <ActionRow align="start" className="mt-2">
        {refused > 0 && (
          <Link to="/kasir" className="inline-flex min-h-11 items-center font-semibold underline">
            Buka kasir
          </Link>
        )}
        {waiting > 0 && (
          <Button type="outline" color="light" size="small" width="auto" isLoading={busy} onClick={() => void flush()}>
            Kirim sekarang
          </Button>
        )}
      </ActionRow>
    </Alert>
  )
}

function TempReceipt({ item }: { item: QueuedSale }) {
  return (
    <div className="rounded-lg border border-border-light bg-white p-3 text-sm print:border-0" aria-label={`Struk sementara ${tempReceiptLabel(item.localNumber)}`}>
      <p className="font-semibold">Struk sementara {tempReceiptLabel(item.localNumber)}</p>
      <p className="text-default-secondary">Menunggu sinyal. Nomor struk yang asli diberikan setelah terkirim.</p>
      <ul className="mt-2">
        {item.lines.map((l, n) => (
          <li key={n} className="flex justify-between gap-3">
            <span>{l.name}</span>
            <span>× {l.qty}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 flex justify-between font-semibold">
        <span>Harus dibayar ({item.label})</span>
        <span>{rupiah(item.amount)}</span>
      </p>
      <p className="mt-1 text-xs text-default-secondary">
        Harga akhir dihitung ulang oleh server saat terkirim.
      </p>
    </div>
  )
}

export function SaleOutboxPanel() {
  const { items, busy, flush, refresh, actorId } = useSaleOutbox()
  const [open, setOpen] = useState<string>()
  const [confirmDel, setConfirmDel] = useState<string>()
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
                  <span className="block font-semibold text-default-primary">
                    {tempReceiptLabel(i.localNumber)} · {i.label}
                  </span>
                  <Badge color={i.error ? 'danger' : 'warning'}>{i.error ? 'Ditolak' : 'Menunggu sinyal'}</Badge>
                </span>
                <span className="whitespace-nowrap font-semibold text-default-primary">{rupiah(i.amount)}</span>
              </div>
              {open === i.key && <TempReceipt item={i} />}
              {i.error && (
                <p role="alert" className="text-sm text-default-error">
                  {i.error}
                </p>
              )}
              <ActionRow align="start">
                {i.error && confirmDel === i.key && (
                  <p role="alert" className="w-full text-sm text-default-primary">
                    Hapus penjualan ini? Penjualan ini tidak akan tercatat di laporan dan stok.
                  </p>
                )}
                {i.error && confirmDel === i.key && (
                  <Button type="outline" color="light" size="small" width="auto" onClick={() => setConfirmDel(undefined)}>
                    Batal
                  </Button>
                )}
                {i.error && (
                  <Button
                    type="outline"
                    color="danger"
                    size="small"
                    width="auto"
                    onClick={() => {
                      if (confirmDel !== i.key) return setConfirmDel(i.key)
                      saleOutbox.remove(deviceStore(), actorId, i.key)
                      setConfirmDel(undefined)
                      refresh()
                    }}
                  >
                    {confirmDel === i.key ? 'Ya, hapus' : 'Hapus'}
                  </Button>
                )}
                {i.error && (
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
                )}
                <Button type="outline" color="light" size="small" width="auto" onClick={() => setOpen(open === i.key ? undefined : i.key)}>
                  {open === i.key ? 'Tutup struk' : 'Lihat struk'}
                </Button>
              </ActionRow>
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
