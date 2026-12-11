import { createFileRoute, Link, useNavigate, useRouter } from '@tanstack/react-router'
import {
  Alert,
  Badge,
  Button,
  SelectionCard,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@umkmall/ui'
import { useEffect, useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { StateView } from '@/components/illustration'
import { ListPager } from '@/components/list-pager'
import { Empty, NoAccess, Page, PageError, PageLoading, Panel } from '@/components/page'
import { useCan } from '@/components/shell'
import { notifySuccess, showError } from '@/lib/feedback'
import { pageOf, perPageOf, type PageSearch } from '@/lib/paging'
import { rupiah } from '@/lib/rupiah'
import { QrCode } from '../kasir/-online-pay'
import { countdown } from '../kasir/-online'
import {
  creditsLabel,
  dateTimeText,
  keepPolling,
  POLL_MS,
  receiptLines,
  stageOf,
  stageText,
  STATUS_COLORS,
  STATUS_LABELS,
  type Packages,
  type Purchase,
  type PurchasePage,
  type Receipt,
} from './-credits'
import { buyCredits, cancelPurchase, checkPurchase, getPurchase, loadCredits, type Answer } from './-credits-api'

// Design 73 v5 (owner approved 2026-12-11), plan 2026-12-11-006: the owner buys assistant credits with QRIS. One
// address, three views: choose a package (with the purchase history), pay (`?beli=<purchase>`), receipt
// (`?struk=<purchase>`). pos-api owns every status; this screen asks every 3 seconds and shows what it answers.

type Search = PageSearch & { beli?: string; struk?: string }
const idOf = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined)

export const Route = createFileRoute('/asisten/kuota')({
  validateSearch: (s: Record<string, unknown>): Search => ({
    page: pageOf(s.page),
    perPage: perPageOf(s.perPage),
    beli: idOf(s.beli),
    struk: idOf(s.struk),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadCredits({ data: deps }),
  component: CreditsPage,
  pendingComponent: PageLoading,
  errorComponent: PageError,
})

const CRUMBS = [{ label: 'Asisten POS', to: '/asisten' }, { label: 'Beli kuota' }]

function newKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}-key`
}

function CreditsPage() {
  const data = Route.useLoaderData()
  const search = Route.useSearch()
  const allowed = useCan('payments.manage')
  const go = useNavigate({ from: '/asisten/kuota' })

  if (!allowed) {
    return (
      <Page title="Beli kuota Asisten" crumbs={CRUMBS}>
        <NoAccess permission="Mengelola pembayaran toko" />
      </Page>
    )
  }

  const back = () => void go({ search: (s) => ({ page: s.page, perPage: s.perPage }) })

  if (search.struk) {
    return (
      <Page title="Struk pembelian kuota" crumbs={CRUMBS}>
        <ReceiptView receipt={data.receipt} onBack={back} />
      </Page>
    )
  }
  if (search.beli) {
    return (
      <Page title="Bayar kuota" crumbs={CRUMBS}>
        <PayView
          // A new purchase is a new pay step: its timers and its state start over.
          key={search.beli}
          first={data.purchase}
          onBack={back}
          onOpen={(id) => void go({ search: (s) => ({ page: s.page, perPage: s.perPage, beli: id }), replace: true })}
          onReceipt={(id) => void go({ search: (s) => ({ page: s.page, perPage: s.perPage, struk: id }) })}
        />
      </Page>
    )
  }
  return (
    <Page title="Beli kuota Asisten" crumbs={CRUMBS}>
      <ChooseView packages={data.packages} onBought={(id) => void go({ search: (s) => ({ ...s, beli: id }) })} />
      <HistoryView
        history={data.history}
        onPage={(n) => void go({ search: (s) => ({ ...s, page: n > 1 ? n : undefined }) })}
        onPerPage={(n) => void go({ search: (s) => ({ ...s, perPage: n, page: undefined }) })}
      />
    </Page>
  )
}

function failed(error: Extract<Answer<unknown>, { ok: false }>, action: string, retry?: () => void) {
  showError({ status: error.status, code: error.code, error: error.error }, { action, retry, fallback: error.error })
}

/**
 * Starts a purchase. The key is kept until pos-api answers, so "Coba lagi" after a lost answer asks for the same
 * purchase and never makes a second bill.
 */
function useBuy(onBought: (id: string) => void) {
  const key = useRef<string | null>(null)
  const [busy, setBusy] = useState(false)
  const buy = async (code: string) => {
    if (busy) return
    setBusy(true)
    key.current ??= newKey()
    const r = await buyCredits({ data: { package: code, key: key.current } }).catch(() => null)
    setBusy(false)
    if (!r) return failed({ ok: false, status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }, 'membuat kode QR', () => void buy(code))
    if (!r.ok) {
      // A clear refusal ends this request; no answer (503, no signal) keeps the key for the retry.
      if (r.status !== 0 && r.status < 500) key.current = null
      return failed(r, 'membuat kode QR', () => void buy(code))
    }
    key.current = null
    onBought(r.data.id)
  }
  return { buy, busy }
}

function ChooseView({ packages, onBought }: { packages: Answer<Packages>; onBought: (id: string) => void }) {
  const router = useRouter()
  const list = packages.ok ? packages.data.packages : []
  const [picked, setPicked] = useState(list[1]?.code ?? list[0]?.code ?? '')
  const { buy, busy } = useBuy(onBought)

  if (!packages.ok) {
    return (
      <Panel>
        <StateView
          kind="offline"
          title="Paket kuota belum bisa dimuat"
          action={<Button onClick={() => void router.invalidate()}>Muat ulang</Button>}
        >
          {packages.error}
        </StateView>
      </Panel>
    )
  }
  if (!packages.data.enabled || list.length === 0) {
    return (
      <Panel className="p-4 md:p-6">
        <Alert variant="info">
          Pembelian kuota belum dibuka di POS ini. Kuota gratis tetap datang setiap tanggal 1.
        </Alert>
      </Panel>
    )
  }
  const chosen = list.find((p) => p.code === picked) ?? list[0]
  return (
    <Panel className="flex flex-col gap-4 p-4 md:p-6">
      <SelectionCard
        label="Pilih paket"
        columns={1}
        disabled={busy}
        options={list.map((p) => ({ value: p.code, label: creditsLabel(p.credits), badge: rupiah(p.price) }))}
        value={[chosen.code]}
        onValueChange={(v) => setPicked(v[0] ?? chosen.code)}
      />
      <p className="text-sm text-default-secondary">
        Harga sudah termasuk PPN {packages.data.taxPerCent}%. Kredit berlaku {packages.data.validMonths} bulan sejak dibayar
        dan baru dipakai setelah kuota gratis bulan itu habis.
      </p>
      <ActionRow>
        <Button type="outline" asChild>
          <Link to="/asisten">Kembali</Link>
        </Button>
        <Button isLoading={busy} disabled={busy} onClick={() => void buy(chosen.code)}>
          Bayar {rupiah(chosen.price)} dengan QRIS
        </Button>
      </ActionRow>
    </Panel>
  )
}

function PayView({
  first,
  onBack,
  onOpen,
  onReceipt,
}: {
  first: Answer<Purchase> | null
  onBack: () => void
  onOpen: (id: string) => void
  onReceipt: (id: string) => void
}) {
  const router = useRouter()
  const [purchase, setPurchase] = useState<Purchase | null>(first?.ok ? first.data : null)
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState<null | 'check' | 'cancel' | 'renew'>(null)
  const { buy, busy: buying } = useBuy(onOpen)
  const id = purchase?.id
  const polling = purchase ? keepPolling(purchase) : false
  const wasPaid = useRef(purchase?.status === 'paid')

  // The poll: one request at a time, none while an action runs, an older answer never replaces a newer one.
  useEffect(() => {
    if (!polling || !id || busy) return
    let live = true
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      const r = await getPurchase({ data: id }).catch(() => null)
      if (!live) return
      if (r?.ok) setPurchase(r.data)
      timer = setTimeout(() => void tick(), POLL_MS)
    }
    timer = setTimeout(() => void tick(), POLL_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [polling, id, busy])

  useEffect(() => {
    if (!polling) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [polling])

  useEffect(() => {
    if (purchase?.status === 'paid' && !wasPaid.current) {
      wasPaid.current = true
      notifySuccess(`Kuota bertambah ${creditsLabel(purchase.credits)}`)
    }
  }, [purchase])

  if (!purchase) {
    const missing = first && !first.ok && first.status === 404
    return (
      <Panel>
        <StateView
          kind={missing ? 'search' : 'offline'}
          title={missing ? 'Pembelian tidak ditemukan' : 'Pembelian belum bisa dimuat'}
          action={
            <>
              <Button type="outline" onClick={onBack}>
                Kembali
              </Button>
              {!missing && <Button onClick={() => void router.invalidate()}>Muat ulang</Button>}
            </>
          }
        >
          {missing ? 'Periksa riwayat pembelian untuk melihat pembelian toko ini.' : first && !first.ok ? first.error : null}
        </StateView>
      </Panel>
    )
  }

  const act = async (kind: 'check' | 'cancel', label: string) => {
    if (busy) return
    setBusy(kind)
    const r = await (kind === 'check' ? checkPurchase : cancelPurchase)({ data: purchase.id }).catch(() => null)
    setBusy(null)
    if (!r) return failed({ ok: false, status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }, label, () => void act(kind, label))
    if (!r.ok) return failed(r, label, () => void act(kind, label))
    setPurchase(r.data)
    if (kind === 'check' && r.data.status === 'awaiting_payment') notifySuccess('Pembayaran belum masuk')
  }

  // "Buat QR baru": a bill that may still take money is closed first; one paid a moment earlier becomes paid instead.
  const renew = async () => {
    if (busy || buying) return
    if (purchase.status === 'awaiting_payment') {
      setBusy('renew')
      const r = await cancelPurchase({ data: purchase.id }).catch(() => null)
      setBusy(null)
      if (!r) return failed({ ok: false, status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }, 'membuat kode QR baru', () => void renew())
      if (!r.ok) return failed(r, 'membuat kode QR baru', () => void renew())
      setPurchase(r.data)
      if (r.data.status === 'paid') return
    }
    await buy(purchase.package)
  }

  const stage = stageOf(purchase, now)
  const working = busy !== null || buying
  const summary = (
    <p className="text-center text-default-secondary">
      {creditsLabel(purchase.credits)} · <strong className="text-default-primary">{rupiah(purchase.amount)}</strong>
    </p>
  )

  if (stage === 'waiting') {
    const left = countdown(purchase.payment?.expiresAt ?? null, now)
    return (
      <Panel className="mx-auto flex w-full max-w-md flex-col gap-4 p-4 md:p-6">
        <h2 className="text-center text-lg font-semibold text-default-primary">Pindai QRIS untuk membayar</h2>
        {summary}
        <QrCode value={purchase.payment?.qrString ?? ''} label={`Kode QRIS untuk membayar ${rupiah(purchase.amount)}`} />
        {left && (
          <p className="text-center text-sm text-default-secondary" role="timer" aria-live="off">
            Berlaku <strong className="tabular-nums text-default-primary">{left.text}</strong> lagi
          </p>
        )}
        <p className="text-center text-sm text-default-secondary">
          Buka aplikasi bank atau dompet digital, pindai kode ini, lalu bayar tepat {rupiah(purchase.amount)}. Kuota
          bertambah begitu pembayaran masuk.
        </p>
        <ActionRow stacked>
          <Button type="outline" isLoading={busy === 'cancel'} disabled={working} onClick={() => void act('cancel', 'membatalkan pembelian')}>
            Batalkan
          </Button>
          <Button isLoading={busy === 'check'} disabled={working} onClick={() => void act('check', 'mengecek pembayaran')}>
            Cek pembayaran
          </Button>
        </ActionRow>
      </Panel>
    )
  }

  const words = stageText(purchase, stage, rupiah)
  return (
    <Panel className="mx-auto w-full max-w-md">
      <StateView
        kind={stage === 'paid' ? 'success' : stage === 'failed' ? 'error' : stage === 'preparing' ? 'offline' : 'receipt'}
        title={words.title}
        live
        action={
          stage === 'paid' ? (
            <>
              <Button type="outline" onClick={() => onReceipt(purchase.id)}>
                Lihat struk
              </Button>
              <Button asChild>
                <Link to="/asisten">Kembali ke Asisten</Link>
              </Button>
            </>
          ) : (
            <>
              {stage === 'qr_over' ? (
                <Button type="outline" isLoading={busy === 'check'} disabled={working} onClick={() => void act('check', 'mengecek pembayaran')}>
                  Cek pembayaran
                </Button>
              ) : (
                <Button type="outline" disabled={working} onClick={onBack}>
                  Kembali
                </Button>
              )}
              <Button isLoading={busy === 'renew' || buying} disabled={working} onClick={() => void renew()}>
                Buat QR baru
              </Button>
            </>
          )
        }
      >
        {words.body}
      </StateView>
      {stage !== 'paid' && <div className="pb-4">{summary}</div>}
    </Panel>
  )
}

function ReceiptView({ receipt, onBack }: { receipt: Answer<Receipt> | null; onBack: () => void }) {
  const router = useRouter()
  if (!receipt?.ok) {
    const none = receipt && (receipt.status === 404 || receipt.status === 409)
    return (
      <Panel>
        <StateView
          kind={none ? 'receipt' : 'offline'}
          title={none ? 'Struk tidak ada' : 'Struk belum bisa dimuat'}
          action={
            <>
              <Button type="outline" onClick={onBack}>
                Kembali
              </Button>
              {!none && <Button onClick={() => void router.invalidate()}>Muat ulang</Button>}
            </>
          }
        >
          {none ? 'Struk hanya ada untuk pembelian yang sudah lunas.' : (receipt?.error ?? null)}
        </StateView>
      </Panel>
    )
  }
  return (
    <Panel className="mx-auto flex w-full max-w-md flex-col gap-4 p-4 md:p-6">
      <dl className="flex flex-col">
        {receiptLines(receipt.data, rupiah).map((l) => (
          <div key={l.label} className="flex items-baseline justify-between gap-4 border-b border-default-secondary py-2 last:border-b-0">
            <dt className="text-sm text-default-secondary">{l.label}</dt>
            <dd className={`min-w-0 break-words text-right text-default-primary ${l.strong ? 'text-lg font-bold' : ''}`}>{l.value}</dd>
          </div>
        ))}
      </dl>
      <ActionRow className="print:hidden">
        <Button type="outline" onClick={onBack}>
          Kembali
        </Button>
        <Button onClick={() => window.print()}>Cetak struk</Button>
      </ActionRow>
    </Panel>
  )
}

function HistoryView({
  history,
  onPage,
  onPerPage,
}: {
  history: Answer<PurchasePage>
  onPage: (n: number) => void
  onPerPage: (n: number) => void
}) {
  const router = useRouter()
  const heading = <h2 className="px-4 pt-4 text-lg font-semibold text-default-primary md:px-6">Riwayat pembelian</h2>
  if (!history.ok) {
    return (
      <Panel>
        {heading}
        <StateView
          kind="offline"
          size="sm"
          title="Riwayat belum bisa dimuat"
          action={<Button onClick={() => void router.invalidate()}>Muat ulang</Button>}
        >
          {history.error}
        </StateView>
      </Panel>
    )
  }
  const { items, page, perPage, total } = history.data
  if (total === 0) {
    return (
      <Panel>
        {heading}
        <Empty kind="receipt" size="sm" title="Belum ada pembelian kuota">
          Pembelian yang Anda buat muncul di sini, lengkap dengan struknya.
        </Empty>
      </Panel>
    )
  }
  const action = (p: Purchase) =>
    p.status === 'paid' ? (
      <Link to="/asisten/kuota" search={{ struk: p.id }} className="inline-flex min-h-11 items-center font-medium text-default-brand hover:underline">
        Struk
      </Link>
    ) : p.status === 'awaiting_payment' ? (
      <Link to="/asisten/kuota" search={{ beli: p.id }} className="inline-flex min-h-11 items-center font-medium text-default-brand hover:underline">
        Lanjut bayar
      </Link>
    ) : null
  return (
    <Panel>
      {heading}
      <div className="hidden md:block">
        <Table density="comfortable">
          <TableHeader>
            <TableRow>
              <TableHead>Tanggal</TableHead>
              <TableHead>Paket</TableHead>
              <TableHead className="text-right">Harga</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>
                <span className="sr-only">Aksi</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="whitespace-nowrap">{dateTimeText(p.paidAt ?? p.createdAt)}</TableCell>
                <TableCell>{creditsLabel(p.credits)}</TableCell>
                <TableCell className="whitespace-nowrap text-right">{rupiah(p.amount)}</TableCell>
                <TableCell>
                  <Badge color={STATUS_COLORS[p.status]}>{STATUS_LABELS[p.status]}</Badge>
                </TableCell>
                <TableCell className="text-right">{action(p)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="divide-y divide-default-secondary md:hidden">
        {items.map((p) => (
          <li key={p.id} className="flex flex-col gap-1 px-4 py-3">
            <span className="flex items-baseline justify-between gap-3">
              <span className="font-medium text-default-primary">{creditsLabel(p.credits)}</span>
              <span className="whitespace-nowrap font-semibold">{rupiah(p.amount)}</span>
            </span>
            <span className="text-sm text-default-secondary">{dateTimeText(p.paidAt ?? p.createdAt)}</span>
            <span className="flex items-center justify-between gap-3">
              <Badge color={STATUS_COLORS[p.status]}>{STATUS_LABELS[p.status]}</Badge>
              {action(p)}
            </span>
          </li>
        ))}
      </ul>
      <ListPager page={page} perPage={perPage} total={total} shown={items.length} noun="pembelian" onPage={onPage} onPerPage={onPerPage} />
    </Panel>
  )
}
