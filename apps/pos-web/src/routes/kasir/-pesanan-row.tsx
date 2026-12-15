import { Alert, Button, Dialog, Radio, TextField } from '@lapak/ui/primitives'
import { useCallback, useEffect, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { ListPager } from '@/components/list-pager'
import { ErrorText } from '@/components/pos-page'
import { notifySuccess, showError } from '@/lib/feedback'
import { rupiah } from '@/lib/rupiah'
import { phoneText } from '../k/-wa'
import { acceptCatalogOrder, countCatalogOrders, listCatalogOrders, rejectAllCatalogOrders, rejectCatalogOrder } from './-pesanan-api'
import {
  REJECT_REASONS,
  orderMeta,
  priceChange,
  rejectReady,
  type CatalogOrder,
  type CatalogOrders,
  type RejectReason,
} from './-pesanan'

const PER_PAGE = 10
/** The till asks for the count again this often, so a new order shows without a reload. */
const POLL_MS = 60_000

/**
 * G2b "Pesanan masuk" (design 88b): orders from the public catalogue. The row shows only while orders wait (or when
 * the Dasbor link opened the list). "Kode cocok" makes a held cart; with an empty cart it opens at once.
 */
export function CatalogOrdersRow({
  hasCart,
  startOpen,
  onOpen,
}: {
  hasCart: boolean
  startOpen: boolean
  onOpen: (holdId: string) => Promise<boolean>
}) {
  const [count, setCount] = useState(0)
  const [open, setOpen] = useState(startOpen)

  const refreshCount = useCallback(async () => {
    const r = await countCatalogOrders().catch(() => null)
    if (r?.ok) setCount(r.data.pending)
  }, [])
  useEffect(() => {
    void refreshCount()
    const t = setInterval(() => document.visibilityState === 'visible' && void refreshCount(), POLL_MS)
    return () => clearInterval(t)
  }, [refreshCount])

  if (count === 0 && !open) return null
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-default-secondary">Pesanan katalog</dt>
      <dd className="text-right">
        <button type="button" onClick={() => setOpen(true)} className="min-h-11 font-medium text-default-brand hover:underline">
          Pesanan masuk ({count})
        </button>
      </dd>
      {open && (
        <OrdersDialog
          hasCart={hasCart}
          onOpen={onOpen}
          onChanged={setCount}
          onClose={() => {
            setOpen(false)
            void refreshCount()
          }}
        />
      )}
    </div>
  )
}

function OrdersDialog({
  hasCart,
  onOpen,
  onChanged,
  onClose,
}: {
  hasCart: boolean
  onOpen: (holdId: string) => Promise<boolean>
  onChanged: (total: number) => void
  onClose: () => void
}) {
  const [page, setPage] = useState(1)
  const [data, setData] = useState<CatalogOrders>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState<string>()
  const [rejecting, setRejecting] = useState<CatalogOrder | 'all'>()

  const load = useCallback(async () => {
    setError(undefined)
    const r = await listCatalogOrders({ data: { page, perPage: PER_PAGE } }).catch(() => null)
    if (!r || !r.ok) return setError('Pesanan belum bisa dimuat.')
    setData(r.data)
    onChanged(r.data.total)
  }, [page, onChanged])
  useEffect(() => {
    void load()
  }, [load])

  const accept = async (o: CatalogOrder) => {
    setBusy(o.id)
    const r = await acceptCatalogOrder({ data: o.id }).catch(() => null)
    if (!r || !r.ok) {
      setBusy(undefined)
      showError(r ?? { status: 0 }, { action: 'menerima pesanan', fallback: 'Pesanan belum masuk ke keranjang.' })
      return void load()
    }
    if (!hasCart && (await onOpen(r.data.holdId))) {
      setBusy(undefined)
      notifySuccess(`Pesanan ${o.code} masuk ke keranjang`)
      return onClose()
    }
    setBusy(undefined)
    notifySuccess(`Pesanan ${o.code} ditahan. Buka dari Keranjang ditahan setelah pelanggan ini.`)
    void load()
  }

  const wa = data?.waPhone ? phoneText(data.waPhone) : null
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()} centered title={`Pesanan masuk${data ? ` (${data.total})` : ''}`}>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 pb-6 text-sm">
        <p className="text-default-primary">
          Dari katalog online. Sebelum menerima, cek kodenya di HP yang memegang WhatsApp toko{wa ? ` (${wa})` : ''}.
        </p>
        <p className="text-default-secondary">Kasir yang tidak memegang HP itu: tanyakan ke pemilik dulu.</p>
        {error && (
          <div className="space-y-2">
            <ErrorText>{error}</ErrorText>
            <ActionRow align="start">
              <Button type="outline" color="primary" width="auto" onClick={() => void load()}>
                Coba lagi
              </Button>
            </ActionRow>
          </div>
        )}
        {!data && !error && <p className="text-default-secondary">Memuat pesanan...</p>}
        {data && data.rows.length === 0 && (
          <div className="space-y-1">
            <p className="text-default-primary">Belum ada pesanan dari katalog.</p>
            <p className="text-default-secondary">Bagikan alamat katalog di Pengaturan, Katalog online.</p>
          </div>
        )}
        <ul className="space-y-3">
          {data?.rows.map((o) => (
            <OrderCard
              key={o.id}
              o={o}
              busy={busy === o.id}
              locked={busy !== undefined}
              onAccept={() => void accept(o)}
              onReject={() => setRejecting(o)}
            />
          ))}
        </ul>
        {data && data.total >= 2 && (
          <div className="space-y-2 rounded-[12px] border border-default-primary p-3">
            <p className="text-default-secondary">Banyak pesanan yang tidak dikenal? Tolak semuanya sekaligus.</p>
            <ActionRow align="start">
              <Button type="outline" color="danger" width="auto" disabled={busy !== undefined} onClick={() => setRejecting('all')}>
                Tolak semua ({data.total})
              </Button>
            </ActionRow>
          </div>
        )}
        {data && (
          <ListPager page={page} perPage={PER_PAGE} total={data.total} shown={data.rows.length} noun="pesanan" onPage={setPage} footerFrom={PER_PAGE + 1} />
        )}
      </div>
      {rejecting && (
        <RejectDialog
          order={rejecting === 'all' ? undefined : rejecting}
          count={rejecting === 'all' ? (data?.total ?? 0) : 1}
          onClose={() => setRejecting(undefined)}
          onDone={() => {
            setRejecting(undefined)
            void load()
          }}
        />
      )}
    </Dialog>
  )
}

function OrderCard({
  o,
  busy,
  locked,
  onAccept,
  onReject,
}: {
  o: CatalogOrder
  busy: boolean
  locked: boolean
  onAccept: () => void
  onReject: () => void
}) {
  const changes = o.lines.map(priceChange).filter((t): t is string => t !== null)
  return (
    <li className="space-y-2 rounded-2xl border border-default-primary p-3">
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-xl font-bold tracking-widest text-default-primary">{o.code}</span>
        <span className="rounded-[8px] bg-weak-brand px-2 py-1 text-default-brand">Belum dicek</span>
      </div>
      <p className="text-default-secondary">{orderMeta(o)}</p>
      <ul className="space-y-1">
        {o.lines.map((l) => (
          <li key={l.productId} className="flex justify-between gap-3">
            <span className="min-w-0 break-words">
              {l.qty} x {l.name}
            </span>
            <span>{rupiah(l.qty * l.price)}</span>
          </li>
        ))}
      </ul>
      <p className="flex justify-between font-semibold">
        <span>Perkiraan total</span>
        <span>{rupiah(o.total)}</span>
      </p>
      {o.note && <p className="break-words text-default-secondary">Catatan: {o.note}</p>}
      {changes.map((c) => (
        <Alert key={c} variant="warning">
          {c}
        </Alert>
      ))}
      <p className="text-default-secondary">
        Sudah ada chat WhatsApp dengan kode {o.code} di HP toko? Kalau belum, tunggu atau tolak. Pesanan tanpa chat hilang
        sendiri dalam 24 jam.
      </p>
      <ActionRow stacked>
        <Button type="outline" color="light" disabled={locked} onClick={onReject}>
          Tolak
        </Button>
        <Button isLoading={busy} disabled={locked} onClick={onAccept}>
          Kode cocok, masukkan ke keranjang
        </Button>
      </ActionRow>
    </li>
  )
}

function RejectDialog({
  order,
  count,
  onClose,
  onDone,
}: {
  /** One order, or none for "Tolak semua" (every pending order of the store). */
  order?: CatalogOrder
  count: number
  onClose: () => void
  onDone: () => void
}) {
  const [reason, setReason] = useState<RejectReason | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async () => {
    if (!rejectReady(reason, note) || !reason) return
    setBusy(true)
    const body = { reason, note: note.trim() }
    const r = order
      ? await rejectCatalogOrder({ data: { id: order.id, ...body } }).catch(() => null)
      : await rejectAllCatalogOrders({ data: body }).catch(() => null)
    setBusy(false)
    if (!r || !r.ok) {
      showError(r ?? { status: 0 }, { action: 'menolak pesanan', fallback: 'Pesanan belum ditolak.' })
      return
    }
    notifySuccess(order ? `Pesanan ${order.code} ditolak` : 'Semua pesanan ditolak')
    onDone()
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()} centered size="small" title={order ? `Tolak pesanan ${order.code}?` : `Tolak semua ${count} pesanan?`}>
      <div className="space-y-3 px-6 pb-6 text-sm">
        <p className="text-default-primary">
          {order
            ? 'Pesanan dihapus dari daftar. Kabari pembeli sendiri di WhatsApp.'
            : 'Semua pesanan yang menunggu dihapus dari daftar, juga yang tidak tampil di halaman ini. Kabari pembeli yang Anda kenal di WhatsApp.'}
        </p>
        <fieldset className="space-y-2">
          <legend className="sr-only">Alasan</legend>
          {REJECT_REASONS.map((r) => (
            <Radio
              key={r.key}
              name="alasan-tolak"
              label={r.label}
              checked={reason === r.key}
              onChange={() => setReason(r.key)}
            />
          ))}
        </fieldset>
        {reason === 'other' && (
          <TextField label="Catatan (wajib)" value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} />
        )}
        <ActionRow>
          <Button type="outline" color="light" disabled={busy} onClick={onClose}>
            Batal
          </Button>
          <Button color="danger" isLoading={busy} disabled={!rejectReady(reason, note)} onClick={() => void send()}>
            {order ? 'Tolak pesanan' : 'Tolak semua'}
          </Button>
        </ActionRow>
      </div>
    </Dialog>
  )
}
