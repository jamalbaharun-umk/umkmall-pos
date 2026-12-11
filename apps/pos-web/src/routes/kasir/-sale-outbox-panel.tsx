import { Link, useRouter } from '@tanstack/react-router'
import { Alert, Badge, Button, toast } from '@lapak/ui/primitives'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { Panel } from '@/components/page'
import { rupiah } from '@/components/pos-page'
import { useActorId } from '@/components/shell'
import { notifySuccess, showError } from '@/lib/feedback'
import { TextField } from '@lapak/ui/primitives'
import { deviceStore } from '@/lib/outbox'
import { createSale } from './-api'
import { asCashSale, kasbonRest, manualFlushNote, PIN_LATER_TEXT, refusedForLimit, saleOutbox, sentText, tempReceiptLabel, withSmallerKasbon, type QueuedSale } from './-sale-outbox'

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

  const flush = useCallback(async (manual = false) => {
    const store = deviceStore()
    if (running.current || saleOutbox.read(store, actorId).length === 0) return setItems(saleOutbox.read(store, actorId))
    running.current = true
    setBusy(true)
    try {
      const sent: { localNumber: number; number: number | null }[] = []
      const r = await saleOutbox.flush(store, actorId, async (i) => {
        const res = await createSale({ data: { key: i.key, ...i.body } })
        if (!res.ok)
          return {
            ok: false,
            status: res.status ?? 422,
            error: res.error,
            refusal: { code: res.code, ...(res.creditLimit ?? {}) },
          }
        sent.push({ localNumber: i.localNumber, number: res.data.number ?? null })
        return { ok: true }
      })
      setItems(r.left)
      const note = manual ? manualFlushNote(r.sent, r.left.filter((i) => !i.error).length) : null
      if (note) toast(note, { variant: 'info', id: 'pos-no-signal' })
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

  // Also tells the other readers on the screen (the header chip) that the list changed.
  const refresh = useCallback(() => {
    setItems(saleOutbox.read(deviceStore(), actorId))
    window.dispatchEvent(new Event(SALE_OUTBOX_CHANGED))
  }, [actorId])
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

/** co-06: stays at the top of the till while sales wait on this device; a tap goes to the list. */
export function QueuedSalesChip() {
  const { items } = useSaleOutbox()
  // R9-a5-04: while the queue panel itself is on screen the chip would sit on top of its text, so it steps aside.
  const [panelInView, setPanelInView] = useState(false)
  const count = items.length
  useEffect(() => {
    const panel = typeof document === 'undefined' ? null : document.getElementById('antrean-offline')
    if (!panel || typeof IntersectionObserver === 'undefined') return setPanelInView(false)
    const seen = new IntersectionObserver(([e]) => setPanelInView(!!e?.isIntersecting))
    seen.observe(panel)
    return () => seen.disconnect()
  }, [count])
  if (items.length === 0 || panelInView) return null
  const refused = items.filter((i) => i.error && i.error !== PIN_LATER_TEXT).length
  const needPin = items.filter((i) => i.error === PIN_LATER_TEXT).length
  // R10-a5-01: a sale is counted once: waiting for signal, waiting for the owner's PIN, or refused.
  const waiting = items.length - refused - needPin
  // R10-r8-07: in the page flow, not sticky: a chip stuck over the product tiles hid the tile under it.
  return (
    <div className="queued-chip flex print:hidden">
      <a
        href="#antrean-offline"
        className="inline-flex min-h-11 items-center gap-2 rounded-full border border-default-primary bg-default-primary px-4 text-sm font-semibold text-default-primary shadow-sm"
      >
        {waiting > 0 && <>{waiting} belum terkirim</>}
        {needPin > 0 && <Badge color="warning">{needPin} menunggu PIN pemilik</Badge>}
        {refused > 0 && <Badge color="danger">{refused} ditolak</Badge>}
      </a>
    </div>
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
      <p className="mt-1">Tutup kasir bisa dipakai setelah semua penjualan ini terkirim. Tunggu sinyal, jangan dihapus kalau masih mau dicatat.</p>
      <ActionRow align="start" className="mt-2">
        {refused > 0 && (
          <Link to="/kasir" className="inline-flex min-h-11 items-center font-semibold underline">
            Buka kasir
          </Link>
        )}
        {waiting > 0 && (
          <Button type="outline" color="light" size="small" width="auto" isLoading={busy} onClick={() => void flush(true)}>
            Kirim sekarang
          </Button>
        )}
      </ActionRow>
    </Alert>
  )
}

function TempReceipt({ item }: { item: QueuedSale }) {
  return (
    <div className="rounded-lg border border-border-light bg-white p-3 text-sm text-black print:border-0" aria-label={`Struk sementara ${tempReceiptLabel(item.localNumber)}`}>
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
      {item.received !== undefined && (
        <>
          <p className="flex justify-between">
            <span>Uang diterima</span>
            <span>{rupiah(item.received)}</span>
          </p>
          <p className="flex justify-between">
            <span>Kembalian</span>
            <span>{rupiah(item.change ?? 0)}</span>
          </p>
        </>
      )}
      {item.received === undefined && (item.body.paid ?? 0) > 0 && (
        <p className="flex justify-between">
          <span>Bayar di muka</span>
          <span>{rupiah(item.body.paid ?? 0)}</span>
        </p>
      )}
      <p className="mt-1 text-xs text-default-secondary">
        Harga akhir dihitung ulang oleh server saat terkirim.
      </p>
    </div>
  )
}

/**
 * A refused queued kasbon is not a dead end (co-03): pay it in cash, shrink it to the customer's limit, or have the
 * owner approve it with their PIN (typed now, sent once, never stored).
 */
function LimitWayOut({
  item,
  cashMethodId,
  onChanged,
}: {
  item: QueuedSale
  cashMethodId?: string
  onChanged: () => void
}) {
  const actorId = useActorId()
  const router = useRouter()
  const [asking, setAsking] = useState(item.error === PIN_LATER_TEXT)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const smaller = withSmallerKasbon(item, item.key)
  const extraCash = (smaller.body.paid ?? 0) - (item.body.paid ?? 0)

  // Sends `sale` now. A new key is made for a changed request: the refused one never became a sale.
  async function sendNow(sale: QueuedSale, ownerPin?: string) {
    setBusy(true)
    setProblem(undefined)
    const store = deviceStore()
    if (sale.key !== item.key) {
      saleOutbox.remove(store, actorId, item.key)
      saleOutbox.add(store, sale)
    }
    const res = await createSale({ data: { key: sale.key, ...sale.body, ...(ownerPin ? { ownerPin } : {}) } }).catch(
      () => null,
    )
    setBusy(false)
    if (!res) {
      onChanged()
      return setProblem('Belum ada sinyal. Penjualan tetap tersimpan di HP; coba lagi saat sinyal kembali.')
    }
    if (res.ok) {
      saleOutbox.remove(store, actorId, sale.key)
      notifySuccess(sentText([{ localNumber: sale.localNumber, number: res.data.number ?? null }]))
      onChanged()
      await router.invalidate()
      return
    }
    onChanged()
    if (res.status === 422 || res.status === 429) setProblem(res.errors?.pin ?? res.error)
    else showError(res, { action: 'mengirim penjualan' })
  }

  return (
    <div className="space-y-2">
      <p className="text-sm text-default-secondary">
        Pelanggan melewati batas kasbon. Panggil pemilik, atau pilih salah satu cara di bawah.
      </p>
      {extraCash > 0 && (
        <p className="text-sm font-semibold text-default-primary">
          Kurangi kasbon: tagih tunai {rupiah(extraCash)} lagi, kasbon jadi {rupiah(kasbonRest(smaller))}.
        </p>
      )}
      <ActionRow stacked>
        {cashMethodId && (
          <Button
            type="outline"
            color="light"
            size="small"
            width="auto"
            disabled={busy}
            onClick={() => void sendNow(asCashSale(item, cashMethodId, crypto.randomUUID()))}
          >
            Ubah jadi tunai
          </Button>
        )}
        <Button
          type="outline"
          color="light"
          size="small"
          width="auto"
          disabled={busy}
          onClick={() => void sendNow(withSmallerKasbon(item, crypto.randomUUID()))}
        >
          Kurangi kasbon
        </Button>
        {!asking && (
          <Button type="outline" color="primary" size="small" width="auto" disabled={busy} onClick={() => setAsking(true)}>
            Setujui dengan PIN pemilik
          </Button>
        )}
      </ActionRow>
      {asking && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (pin) void sendNow({ ...item, error: undefined, refusal: undefined }, pin)
          }}
        >
          <TextField
            label="PIN pemilik"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            size="small"
          />
          <ActionRow align="start">
            <Button htmlType="submit" size="small" width="auto" isLoading={busy} disabled={!pin}>
              Setujui dan kirim
            </Button>
          </ActionRow>
        </form>
      )}
      {problem && (
        <p role="alert" className="text-sm text-default-error">
          {problem}
        </p>
      )}
    </div>
  )
}

export function SaleOutboxPanel({ cashMethodId }: { cashMethodId?: string }) {
  const { items, busy, flush, refresh, actorId } = useSaleOutbox()
  const [open, setOpen] = useState<string>()
  const [confirmDel, setConfirmDel] = useState<string>()
  // Compact by default (360x640 with two sales queued must not fill the screen); a refused sale opens it itself.
  const [expanded, setExpanded] = useState(false)
  if (items.length === 0) return null
  const refusedCount = items.filter((i) => i.error).length
  const showList = expanded || refusedCount > 0
  return (
    <section aria-label="Penjualan belum terkirim" id="antrean-offline" className="scroll-mt-16">
      <Panel className={`mb-4 flex flex-col gap-2 ${showList ? 'p-4' : 'p-3'}`}>
        <div>
          <h2 className="font-semibold text-default-primary">Penjualan belum terkirim ({items.length})</h2>
          {/* off-till-09: one line while collapsed, so the product grid stays on a short screen. */}
          <p className="text-sm text-default-secondary">
            {showList
              ? 'Disimpan di HP ini saat tidak ada sinyal. Dikirim otomatis begitu sinyal kembali. Belum masuk ke laporan dan stok.'
              : 'Dikirim otomatis begitu sinyal kembali.'}
          </p>
        </div>
        {!showList && (
          <ActionRow align="start">
            <Button type="outline" color="light" size="small" width="auto" onClick={() => setExpanded(true)}>
              Lihat daftar
            </Button>
            <Button type="outline" color="primary" size="small" width="auto" isLoading={busy} onClick={() => void flush(true)}>
              Kirim sekarang
            </Button>
          </ActionRow>
        )}
        {showList && (
        <ul className="max-h-[40dvh] divide-y divide-default-primary overflow-y-auto">
          {items.map((i) => (
            <li key={i.key} className="flex flex-col gap-2 py-2">
              <div className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block font-semibold text-default-primary">
                    {tempReceiptLabel(i.localNumber)} · {i.label}
                  </span>
                  <Badge color={i.error && i.error !== PIN_LATER_TEXT ? 'danger' : 'warning'}>
                    {i.error === PIN_LATER_TEXT ? 'Perlu PIN pemilik' : i.error ? 'Ditolak' : 'Menunggu sinyal'}
                  </Badge>
                </span>
                <span className="whitespace-nowrap font-semibold text-default-primary">{rupiah(i.amount)}</span>
              </div>
              {open === i.key && <TempReceipt item={i} />}
              {i.error && (
                <p role="alert" className="text-sm text-default-error">
                  {i.error}
                </p>
              )}
              {i.error && refusedForLimit(i) && <LimitWayOut item={i} cashMethodId={cashMethodId} onChanged={refresh} />}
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
        )}
        {showList && items.some((i) => !i.error) && (
          <ActionRow align="start">
            <Button type="outline" color="primary" size="small" width="auto" isLoading={busy} onClick={() => void flush(true)}>
              Kirim sekarang
            </Button>
          </ActionRow>
        )}
      </Panel>
    </section>
  )
}
