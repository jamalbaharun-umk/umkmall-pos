import { useNavigate } from '@tanstack/react-router'
import { Alert, Badge, Button, Dialog, Icon, Spinner, Text, TextField } from '@lapak/ui'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useConfirm } from '@/components/confirm'
import { rupiah } from '@/components/pos-page'
import { WhatsappReceiptDialog } from '@/components/whatsapp-dialogs'
import { notifySuccess, showError, type FailureLike } from '@/lib/feedback'
import {
  loadAwaitingSales,
  loadPaidFigures,
  cancelSalePayment,
  checkSalePayment,
  getSalePayment,
  paySaleInCash,
  renewSalePayment,
} from './-online-api'
import {
  OPEN_PAST_CODE_TIME,
  POLL_MS,
  resumeDecision,
  type ResumeDecision,
  agoText,
  cashSwitchWarning,
  isLink,
  vaChunks,
  bankName,
  waitingFor,
  cancelBody,
  cashDue,
  cashPaidToSend,
  clockText,
  closedText,
  countdown,
  gatewayLabel,
  isQris,
  keepPolling,
  numberBadge,
  closedLabel,
  holdLabel,
  awaitingContents,
  lateReceiptText,
  outcomeOf,
  renewLabel,
  showRenew,
  type AwaitingSale,
  holdDisambiguation,
  type SalePayment,
} from './-online'
import { parseRupiah, quickAmounts } from './-money'
import { MoneyPreview } from '@/components/money-shortcuts'
import { formatMoneyInput } from '@/lib/money-input'
import { NOT_STORED_TEXT } from './-pending'
import { QUIET_ZONE, qrMatrix, qrPath } from './-qr'
import { useLost } from './-use-lost'
import { ActionRow } from '@/components/action-row'
import { Illustration, StateView } from '@/components/illustration'

export type OnlineFinish =
  | { kind: 'paid'; saleId: string }
  /** The cashier set the sale aside: it stays in "Menunggu" and the till is free for the next customer. */
  | { kind: 'parked'; saleId: string }
  /** `again`: the bill ended unpaid (expired or failed), so the cashier is taken straight to choosing another way to pay. */
  | { kind: 'closed'; saleId: string; again: boolean }

/** The QR of a dynamic QRIS, drawn from its string on a white card (a scanner needs the light margin in dark mode too). */
export function QrCode({
  value,
  label = 'Kode QRIS pembayaran',
  className = '',
}: {
  value: string
  label?: string
  className?: string
}) {
  const drawn = useMemo(() => {
    try {
      const m = qrMatrix(value)
      return { size: m.length, d: qrPath(m) }
    } catch {
      return null
    }
  }, [value])
  if (!drawn)
    return (
      <Alert variant="danger" size="small" role="alert">
        Kode QR tidak bisa ditampilkan. Batalkan penjualan ini lalu coba lagi.
      </Alert>
    )
  const pad = QUIET_ZONE
  const box = drawn.size + pad * 2
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`${-pad} ${-pad} ${box} ${box}`}
      shapeRendering="crispEdges"
      className={`mx-auto aspect-square w-[min(80%,max(12rem,calc(100dvh-28rem)))] max-w-80 shrink-0 [@media(max-height:480px)_and_(orientation:landscape)]:w-60 rounded-lg bg-white text-black ${className}`}
    >
      <path d={drawn.d} fill="currentColor" />
    </svg>
  )
}

/**
 * "Menunggu pembayaran" (UMK-1991): the QR or the VA number of a sale that waits for its payment gateway payment, the
 * 15-minute countdown, and the cashier's actions: Cek status, Ganti ke tunai, Batalkan. pos-api owns every status; this
 * screen asks every 3 seconds and shows what it answers. It ends by payment, by cash, by cancel or by pos-api's own
 * expiry; "Simpan, layani pelanggan lain" only sets it aside, and the sale stays in the waiting list.
 */
export function OnlineWait({
  initial,
  own,
  onFinish,
  onCompleted,
}: {
  initial: SalePayment
  /** The sale was made from the order in the register's cart (false: picked from the list of waiting sales). */
  own: boolean
  onFinish: (r: OnlineFinish) => void
  /** F3-03: the sale is completed (paid and written): the register clears its cart now, not at "Transaksi baru". */
  onCompleted?: (saleId: string) => void
}) {
  const navigate = useNavigate()
  const lost = useLost()
  const id = initial.saleId
  const [payment, setPayment] = useState(initial)
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState<null | 'check' | 'cancel' | 'cash' | 'renew'>(null)
  // A sale pos-api already turned into cash (reload after the intent) goes straight to the cash form.
  const [mode, setMode] = useState<'wait' | 'cash'>(initial.method === 'cash' ? 'cash' : 'wait')
  const [cashText, setCashText] = useState('')
  const [cashError, setCashError] = useState<string>()
  // pos-api answered that the sale IS a cash sale and only its record is missing: the cashier repeats, never goes back.
  const [cashPending, setCashPending] = useState(initial.method === 'cash')
  // The cash and change the completed cash sale recorded: read from the server, never worked out from the typed text.
  const [figures, setFigures] = useState<{ s: 'loading' } | { s: 'error' } | { s: 'ready'; paid: number; change: number }>({ s: 'loading' })
  const [figuresTry, setFiguresTry] = useState(0)
  // pos-api refused the cash switch because another cashier's sale cannot be taken in cash: the button goes away.
  const [notMine, setNotMine] = useState(initial.mine === false)
  const [fails, setFails] = useState(0)
  const lock = useRef(false) // a double tap arrives before `busy` re-renders
  const seq = useRef(0) // an answer to an older request never overwrites a newer one
  const confirm = useConfirm()

  const outcome = outcomeOf(payment)
  const polling = keepPolling(payment)
  const waiting = outcome.kind === 'waiting'

  const apply = (p: SalePayment) => {
    seq.current += 1
    setPayment(p)
  }

  // The sale stays in the register's memory (`-pending.ts`) until this screen is closed after its end: nothing here
  // remembers or forgets it.

  // The poll: one request at a time, none while an action is running, results of an older request dropped.
  useEffect(() => {
    if (!polling) return
    let stop = false
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      if (!lock.current) {
        const at = seq.current
        const r = await getSalePayment({ data: id }).catch(lost)
        if (stop) return
        if (r?.ok) {
          if (seq.current === at) setPayment(r.data)
          setFails(0)
        } else setFails((n) => n + 1)
      }
      timer = setTimeout(tick, POLL_MS)
    }
    timer = setTimeout(tick, POLL_MS)
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [polling, id])

  useEffect(() => {
    if (!waiting || !payment.expiresAt) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [waiting, payment.expiresAt])

  // pos-api turned the sale into a cash sale (another screen, or the first request before a reload): follow it.
  useEffect(() => {
    if (waiting && payment.method === 'cash') {
      setMode('cash')
      setCashPending(true)
    }
  }, [waiting, payment.method])

  // A cash sale that is complete: the paid amount and change come from the sale itself.
  const cashDone = outcome.kind === 'paid' && outcome.cash && outcome.completed
  useEffect(() => {
    if (!cashDone) return
    let gone = false
    setFigures({ s: 'loading' })
    loadPaidFigures({ data: id })
      .then((r) => !gone && setFigures(r.ok ? { s: 'ready', ...r.data } : { s: 'error' }))
      .catch((e) => {
        lost(e)
        if (!gone) setFigures({ s: 'error' })
      })
    return () => {
      gone = true
    }
  }, [cashDone, id, figuresTry])

  // L2-07/L3-02: no toast when the customer paid: the result card says it, and its live region announces it once.

  const left = countdown(payment.expiresAt, now)
  const ago = agoText(payment.lastCheckedAt, now)

  async function check() {
    if (lock.current) return
    lock.current = true
    setBusy('check')
    const r = await checkSalePayment({ data: id }).catch(lost)
    lock.current = false
    setBusy(null)
    if (!r || !r.ok) return showError(r?.failure ?? { status: 0 }, { action: 'memeriksa status pembayaran', retry: () => void check() })
    apply(r.data)
    setFails(0)
    if (outcomeOf(r.data).kind === 'waiting') notifySuccess('Status diperiksa. Belum ada pembayaran masuk.')
  }

  // "Buat QR baru" (UMK-2042): the old bill is closed first and a new one made for this same sale; the cart and the
  // stock stay. The attempt this screen shows makes a repeat (double tap, retry) answer the new bill, never a third.
  async function renew() {
    if (lock.current) return
    lock.current = true
    setBusy('renew')
    const r = await renewSalePayment({ data: { id, attempt: payment.attempt } }).catch(lost)
    lock.current = false
    setBusy(null)
    if (!r || !r.ok) {
      const failure = r?.failure ?? { status: 0 }
      // The customer paid the old code first, or the sale ended: show the true state next to the explanation.
      if (['already_paid', 'not_awaiting', 'renew_unanswered', 'renew_in_progress'].includes(failure.code ?? '')) await refetch()
      return showError(failure, {
        action: 'membuat kode bayar baru',
        retry: failure.status === 0 || failure.code === 'renew_pending' ? () => void renew() : undefined,
      })
    }
    apply(r.data)
    setFails(0)
    setNow(Date.now())
    notifySuccess('Kode bayar baru dibuat. Kode bayar lama sudah ditutup.')
  }

  async function refetch() {
    const r = await getSalePayment({ data: id }).catch(lost)
    if (r?.ok) apply(r.data)
  }

  function askCancel() {
    if (lock.current) return
    confirm.ask(
      'Batalkan pembayaran ini?',
      async (): Promise<FailureLike | void> => {
        lock.current = true
        setBusy('cancel')
        const r = await cancelSalePayment({ data: id }).catch(lost)
        lock.current = false
        setBusy(null)
        if (!r) return { status: 0 }
        if (!r.ok) {
          // The customer paid first, or the sale already ended: show the true state next to the explanation.
          if (r.failure.code === 'already_paid' || r.failure.code === 'not_awaiting') await refetch()
          return r.failure
        }
        // R7-a3-04: the dialog's own title and line say it; no toast on top.
        apply(r.data)
      },
      {
        label: expiredOpen ? 'Batalkan penjualan' : 'Batalkan pembayaran',
        action: 'membatalkan pembayaran',
        body: cancelBody(payment, rupiah),
      },
    )
  }

  async function saveCash() {
    if (lock.current) return
    // Once the intent exists nothing typed is required: the request is only repeated (the field is gone after a reload).
    const checked = cashPaidToSend(cashPending, cashText, payment.amount)
    setCashError('error' in checked ? checked.error : undefined)
    if ('error' in checked) return
    const paid = checked.paid
    lock.current = true
    setBusy('cash')
    const r = await paySaleInCash({ data: { id, paid } }).catch(lost)
    lock.current = false
    setBusy(null)
    if (!r || !r.ok) {
      const failure = r?.failure ?? { status: 0 }
      if (failure.code === 'cash_payment_pending') setCashPending(true)
      if (failure.code === 'not_own_sale') {
        setNotMine(true)
        setMode('wait')
      }
      // The customer paid the QR first (the sale is complete as a QR sale), or the bill is gone: show the true state.
      if (failure.code === 'already_paid' || failure.code === 'not_awaiting') {
        setMode('wait')
        await refetch()
      }
      // The answer was lost: nothing changed, and the bill may be closed. Back to the waiting screen to check first.
      if (failure.code === 'cash_switch_unanswered') setMode('wait')
      return showError(failure, { action: 'mengganti ke tunai', retry: failure.status === 0 || failure.code === 'cash_payment_pending' ? () => void saveCash() : undefined })
    }
    // L3-02: the result card says it; no toast on top.
    apply(r.data)
  }

  // UMK-1987: the paid sale's receipt offered on WhatsApp.
  const [sharing, setSharing] = useState(false)
  const finish = (kind: OnlineFinish['kind'], print = false) => {
    onFinish(
      kind === 'paid' || kind === 'parked'
        ? { kind, saleId: id }
        : { kind, saleId: id, again: own && outcome.kind === 'closed' && outcome.why !== 'cancelled' },
    )
    if (print) void navigate({ to: '/kasir/struk/$id', params: { id }, search: { print: 1 } })
  }

  const done = outcome.kind !== 'waiting' && !(outcome.kind === 'paid' && !outcome.completed)
  const completedOnce = useRef(false)
  useEffect(() => {
    if (completedOnce.current || outcome.kind !== 'paid' || !outcome.completed) return
    completedOnce.current = true
    onCompleted?.(id)
  }, [outcome.kind, outcome.kind === 'paid' && outcome.completed])
  const expiredOpen = waiting && payment.checkoutExpired
  const title =
    outcome.kind === 'paid'
      ? // L3-02: the same words as the till's result card, for every method.
        'Pembayaran dicatat'
      : outcome.kind === 'closed'
        ? closedText(outcome.why, own).title
        : expiredOpen
          ? OPEN_PAST_CODE_TIME.title
          : 'Menunggu pembayaran'
  const method = payment.paymentMethodName || gatewayLabel(payment.method)

  return (
    <>
      <Dialog
        open
        onOpenChange={(o) => !o && done && finish(outcome.kind === 'paid' ? 'paid' : 'closed')}
        dismissible={done}
        size="medium"
        label={title}
      >
        <div
          className="flex max-h-[100dvh] flex-col gap-3 overflow-y-auto px-4 pb-4 pt-3 sm:max-h-[88dvh] sm:gap-4 sm:p-6"
        >
          {/* Only the state changes are announced; the clock text ("Terakhir dicek") is outside any live region. */}
          <p className="sr-only" role="status" aria-live="polite">
            {outcome.kind === 'paid' ? (outcome.completed ? 'Pembayaran dicatat' : 'Pembayaran masuk, menyelesaikan penjualan') : outcome.kind === 'closed' ? closedText(outcome.why, own).title : ''}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Text as="h2" variant="h4" weight="bold">
              {title}
            </Text>
            {!(waiting && mode === 'wait') && (
              <Badge color={outcome.kind === 'paid' ? 'success' : outcome.kind === 'closed' ? 'danger' : 'warning'}>
                {numberBadge(outcome.kind, payment)}
              </Badge>
            )}
          </div>

          {outcome.kind === 'paid' && (
            <div className="flex flex-col items-center gap-2 py-2 text-center">
              <Illustration kind="success" size="sm" />
              <Text variant="h4" weight="bold">
                {rupiah(payment.amount)}
              </Text>
              {!outcome.completed ? (
                <div className="flex items-center gap-2 text-sm text-default-secondary" role="status">
                  <Spinner size="sm" /> Menyelesaikan penjualan…
                </div>
              ) : outcome.cash ? (
                figures.s === 'ready' ? (
                  <dl className="mt-2 w-full max-w-xs space-y-1 text-left text-sm" role="status" aria-label="Rincian penjualan">
                    <PaidRow label="Metode" value="Tunai" />
                    <PaidRow label="Uang diterima" value={rupiah(figures.paid)} />
                    {figures.change > 0 && <PaidRow label="Kembalian" value={rupiah(figures.change)} />}
                    {payment.receiptNumber !== null && <PaidRow label="Struk" value={`#${payment.receiptNumber}`} />}
                  </dl>
                ) : figures.s === 'loading' ? (
                  <div className="flex items-center gap-2 text-sm text-default-secondary" role="status">
                    <Spinner size="sm" /> Mengambil kembalian dari penjualan…
                  </div>
                ) : (
                  <Alert
                    variant="warning"
                    size="small"
                    role="alert"
                    action={
                      <Button type="outline" color="light" size="small" width="auto" onClick={() => setFiguresTry((n) => n + 1)}>
                        Coba lagi
                      </Button>
                    }
                  >
                    Kembalian belum bisa dimuat. Lihat di struk sebelum menyerahkan uang kembali.
                  </Alert>
                )
              ) : (
                <dl className="mt-2 w-full max-w-xs space-y-1 text-left text-sm" aria-label="Rincian penjualan">
                  <PaidRow label="Metode" value={method} />
                  {payment.receiptNumber !== null && <PaidRow label="Struk" value={`#${payment.receiptNumber}`} />}
                  <p className="pt-1 text-xs text-default-secondary">Biaya layanan pembayaran dicatat terpisah, tidak mengurangi total.</p>
                </dl>
              )}
            </div>
          )}

          {outcome.kind === 'closed' && <Illustration kind="error" size="sm" className="mx-auto" />}
          {outcome.kind === 'closed' && (
            <Alert variant={outcome.why === 'cancelled' ? 'warning' : 'danger'} size="small" role="status">
              {/* The dialog's heading already carries the title (R7-a3-04). */}
              {closedText(outcome.why, own).body}
            </Alert>
          )}

          {waiting && mode === 'wait' && (
            <>
              {expiredOpen && (
                <Alert variant="warning" size="small" role="status">
                  {OPEN_PAST_CODE_TIME.body}
                </Alert>
              )}
              <div className="grid grid-cols-1 items-start gap-3 [grid-template-areas:'a'_'c'_'q'_'h'] [@media(max-height:480px)_and_(orientation:landscape)]:grid-cols-[15rem_minmax(0,1fr)] [@media(max-height:480px)_and_(orientation:landscape)]:gap-x-4 [@media(max-height:480px)_and_(orientation:landscape)]:[grid-template-areas:'q_a'_'q_c'_'q_h']">
              <div className="text-center [grid-area:a]">
                <p className="text-sm text-default-secondary">
                  {method} · {numberBadge(outcome.kind, payment)}
                </p>
                <Text variant="h3" weight="bold">
                  {rupiah(payment.amount)}
                </Text>
              </div>
              {left && (
                <p
                  role="timer"
                  className={`text-center text-sm [grid-area:c] ${left.over ? 'font-medium text-default-error' : 'text-default-secondary'}`}
                >
                  {left.over ? 'Menurut jam layar ini, batas waktu kode sudah lewat' : <>Sisa waktu <b>{left.text}</b></>}
                </p>
              )}
              <div className="[grid-area:q]">
              {isQris(payment.checkout) ? (
                <QrCode value={payment.checkout.qrString} />
              ) : isLink(payment.checkout) ? (
                <div className="space-y-2 rounded-lg border border-default-primary p-4" aria-label="Halaman bayar layanan pembayaran">
                  <p className="text-sm text-default-secondary">Bayar lewat halaman layanan pembayaran: pelanggan scan kode ini atau buka tautannya</p>
                  <QrCode value={payment.checkout.paymentUrl} label="Kode QR tautan halaman bayar" />
                  <p className="break-all text-sm font-semibold">{payment.checkout.paymentUrl}</p>
                  <ActionRow>
                    <Button asChild type="outline" color="light" size="small" width="auto">
                      <a href={payment.checkout.paymentUrl} target="_blank" rel="noopener noreferrer">
                        Buka halaman bayar
                      </a>
                    </Button>
                    <Button
                      type="outline"
                      color="light"
                      size="small"
                      width="auto"
                      onClick={() => {
                        const url = payment.checkout && 'paymentUrl' in payment.checkout ? payment.checkout.paymentUrl : ''
                        const share = typeof navigator.share === 'function' ? navigator.share({ url }) : navigator.clipboard.writeText(url)
                        share.then(
                          () => notifySuccess('Tautan dibagikan'),
                          (e: unknown) => {
                            // closing the share sheet is not a failure
                            if (e instanceof DOMException && e.name === 'AbortError') return
                            showError({ error: 'Tautan tidak bisa dibagikan. Salin dari layar.' }, 'membagikan tautan')
                          },
                        )
                      }}
                    >
                      Bagikan tautan
                    </Button>
                  </ActionRow>
                </div>
              ) : payment.checkout ? (
                <div className="rounded-lg border border-default-primary p-4" aria-label="Nomor Virtual Account">
                  <div className="flex justify-between text-sm">
                    <span>Bank</span>
                    <span className="font-semibold">{bankName(payment.checkout.bank)}</span>
                  </div>
                  {payment.checkout.accountName && (
                    <div className="mt-1 flex justify-between gap-3 text-sm">
                      <span>a.n.</span>
                      <span className="text-right font-semibold">{payment.checkout.accountName}</span>
                    </div>
                  )}
                  <p className="mt-2 text-sm text-default-secondary">Nomor Virtual Account</p>
                  <p
                    className="my-1 flex flex-wrap gap-x-3 font-mono text-xl font-bold tracking-wider sm:text-2xl"
                    aria-label={payment.checkout.vaNumber}
                  >
                    {/* each group stays whole: a wrap falls between groups, never inside one (UMK-2058) */}
                    {vaChunks(payment.checkout.vaNumber).map((g, i) => (
                      <span key={i} className="whitespace-nowrap">
                        {g}
                      </span>
                    ))}
                  </p>
                  <Button
                    type="outline"
                    color="light"
                    size="medium"
                    width="auto"
                    onClick={() => {
                      const va = payment.checkout && 'vaNumber' in payment.checkout ? payment.checkout.vaNumber : ''
                      navigator.clipboard.writeText(va).then(
                        () => notifySuccess('Nomor VA disalin'),
                        () =>
                          showError(
                            { error: 'Browser tidak mengizinkan menyalin. Salin nomornya dengan menekan lama.' },
                            'menyalin nomor VA',
                          ),
                      )
                    }}
                  >
                    <Icon name="copy" size="sm" /> Salin nomor
                  </Button>
                </div>
              ) : (
                <Alert variant="warning" size="small" role="alert">
                  Kode bayar belum tersedia. Tekan Cek status pembayaran; bila tetap kosong, batalkan lalu coba lagi.
                </Alert>
              )}
              </div>
              <p className="text-center text-xs text-default-secondary [grid-area:h]">
                {payment.checkout && 'vaNumber' in payment.checkout
                  ? 'Pelanggan memasukkan nomor ini di aplikasi bank; nominalnya sudah terisi. '
                  : isQris(payment.checkout)
                    ? 'Pelanggan scan dari aplikasi bank atau e-wallet mana pun. '
                    : isLink(payment.checkout)
                      ? 'Pelanggan membayar di halaman layanan pembayaran dengan cara yang dipilihnya di sana. '
                      : ''}
                Status dicek otomatis tiap {POLL_MS / 1000} detik
                {ago ? `. Terakhir dicek ${ago}` : ''}. Jangan tutup layar ini. Tanpa pembulatan: pembulatan hanya untuk tunai.
              </p>
              </div>

              {payment.switchingToCash && (
                <Alert variant="info" size="small" role="status">
                  Perpindahan ke tunai belum selesai. Tekan Cek status. Bila tetap begini, Anda bisa mengulang Ganti ke
                  tunai atau membatalkan pembayaran ini.
                </Alert>
              )}
              {fails >= 3 && (
                <Alert variant="warning" size="small" role="alert">
                  Status belum bisa diperiksa (sambungan terputus). Layar mencoba lagi sendiri. Pembayaran tidak hilang.
                </Alert>
              )}
            </>
          )}

          {waiting && mode === 'cash' && (
            <div className="space-y-3">
              {!cashPending && (
                <>
                  <Text as="h3" variant="h5" weight="bold">
                    Ganti ke tunai?
                  </Text>
                  <p className="text-sm text-default-secondary">
                    Kode QR atau nomor bayar ditutup, pelanggan tidak bisa membayar lewat situ lagi. Barang tetap di keranjang. Total tunai dibulatkan ke atas ke Rp100:{' '}
                    <b>{rupiah(cashDue(payment.amount))}</b>.
                  </p>
                  {cashSwitchWarning(payment) && (
                    <Alert variant="warning" size="small">
                      {cashSwitchWarning(payment)}
                    </Alert>
                  )}
                </>
              )}
              {cashPending ? (
                <Alert variant="warning" size="small" role="alert">
                  Penjualan ini sudah menjadi tunai, tetapi uangnya belum tercatat. Tekan Terima uang tunai lagi sampai
                  berhasil.
                </Alert>
              ) : (
                <Alert variant="info" size="small">
                  Bila pelanggan ternyata sudah membayar lewat kode atau nomor itu, penjualan selesai dengan pembayaran tersebut.
                  Jangan terima uang tunainya, atau kembalikan bila sudah diterima.
                </Alert>
              )}
              <dl className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <dt>Total</dt>
                  <dd className="font-semibold">{rupiah(payment.amount)}</dd>
                </div>
                {cashDue(payment.amount) !== payment.amount && (
                  <div className="flex justify-between">
                    <dt>Harus dibayar tunai (dibulatkan ke Rp100)</dt>
                    <dd className="font-semibold">{rupiah(cashDue(payment.amount))}</dd>
                  </div>
                )}
              </dl>
              {!cashPending && (
              <TextField
                label="Uang diterima"
                aria-label="Uang diterima dari pelanggan, dalam rupiah"
                prefix="Rp"
                inputMode="text"
                value={cashText}
                onChange={(e) => {
                  setCashText(formatMoneyInput(e.target.value, cashText))
                  setCashError(undefined)
                }}
                error={cashError}
                placeholder="0"
                autoFocus
              />
              )}
              {!cashPending && (
                <MoneyPreview value={cashText} />
              )}
              {cashPending && (
                <p className="text-sm text-default-secondary">
                  Jumlah uang yang Anda terima sudah dicatat sebagai bagian dari penjualan ini; tidak perlu mengisinya lagi.
                </p>
              )}
              <div className="flex flex-wrap gap-2" aria-label="Nominal cepat" hidden={cashPending}>
                {quickAmounts(cashDue(payment.amount)).map((n) => (
                  <Button
                    key={n}
                    width="auto"
                    size="small"
                    type={parseRupiah(cashText) === n ? 'primary' : 'outline'}
                    color={parseRupiah(cashText) === n ? 'primary' : 'light'}
                    disabled={busy !== null || cashPending}
                    onClick={() => {
                      setCashText(String(n))
                      setCashError(undefined)
                    }}
                  >
                    {n === cashDue(payment.amount) ? 'Uang pas' : rupiah(n)}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {payment.lateReceipts.length > 0 && (
            <Alert variant="warning" size="small" role="status">
              <span className="font-semibold">Pembayaran terlambat.</span> Pelanggan membayar kode yang sudah ditutup atau
              kedaluwarsa, padahal penjualannya sudah dibatalkan atau selesai dengan cara lain. Beri tahu pemilik sekarang:
              uang ini dikembalikan ke pelanggan secara manual, lalu pemilik menandainya "dikembalikan manual".
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {payment.lateReceipts.map((r) => (
                  <li key={r.id}>{lateReceiptText(r, rupiah)}</li>
                ))}
              </ul>
            </Alert>
          )}

          {/* UMK-2146: on a 360x640 phone the actions stay in reach under the scrolling QR. */}
          <div className="sticky bottom-0 -mx-4 -mb-4 flex flex-col gap-2 bg-default-primary px-4 pb-3 pt-2 sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-6 sm:pt-3 [@media(max-height:480px)_and_(orientation:landscape)]:static [@media(max-height:480px)_and_(orientation:landscape)]:mx-0 [@media(max-height:480px)_and_(orientation:landscape)]:mb-0 [@media(max-height:480px)_and_(orientation:landscape)]:px-0">
            {waiting && mode === 'wait' && (
              <>
                {showRenew(payment, left) && (
                  <Button width="auto" className="w-full" isLoading={busy === 'renew'} disabled={busy !== null} onClick={() => void renew()}>
                    <Icon name="rotate-cw" size="sm" /> {renewLabel(payment)}
                  </Button>
                )}
                <Button
                  width="auto"
                  className="w-full"
                  type={showRenew(payment, left) ? 'outline' : 'primary'}
                  color={showRenew(payment, left) ? 'light' : 'primary'}
                  isLoading={busy === 'check'}
                  disabled={busy !== null}
                  onClick={() => void check()}
                >
                  Cek status pembayaran
                </Button>
                {notMine && (
                  <p className="text-center text-xs text-default-secondary">
                    Penjualan kasir lain: hanya kasirnya yang bisa menggantinya ke tunai. Anda tetap bisa mengecek atau membatalkannya.
                  </p>
                )}
                {/* Stacked at every width, "Ganti ke tunai" on top (the reversed column puts the last child first): three
                    natural-width buttons do not fit the dialog's row from `sm`, and the row pushed "Batalkan pembayaran"
                    out of the dialog, under the overlay, where it could not be pressed (found by the browser e2e suite). */}
                <ActionRow stacked>
                  <Button width="auto" type="text" color="danger" disabled={busy !== null} onClick={askCancel}>
                    {expiredOpen ? 'Batalkan penjualan' : 'Batalkan pembayaran'}
                  </Button>
                  <Button
                    width="auto"
                    type="outline"
                    color="light"
                    disabled={busy !== null}
                    onClick={() => {
                      notifySuccess('Penjualan disimpan di Menunggu. Buka lagi dari daftar Menunggu.')
                      finish('parked')
                    }}
                  >
                    Simpan, layani pelanggan lain
                  </Button>
                  {!notMine && (
                    <Button
                      width="auto"
                      type="outline"
                      color="light"
                      disabled={busy !== null}
                      onClick={() => setMode('cash')}
                    >
                      Ganti ke tunai
                    </Button>
                  )}
                </ActionRow>
              </>
            )}
            {waiting && mode === 'cash' && (
              <>
                <Button width="auto" className="w-full" isLoading={busy === 'cash'} disabled={busy !== null} onClick={() => void saveCash()}>
                  {cashPending ? 'Terima uang tunai lagi' : 'Terima uang tunai'}
                </Button>
                {!cashPending ? (
                  <Button
                    width="auto"
                    className="w-full"
                    type="outline"
                    color="light"
                    disabled={busy !== null}
                    onClick={() => {
                      setMode('wait')
                      setCashError(undefined)
                    }}
                  >
                    Kembali ke QR
                  </Button>
                ) : (
                  <Button
                    width="auto"
                    className="w-full"
                    type="text"
                    color="danger"
                    disabled={busy !== null}
                    onClick={askCancel}
                  >
                    Batalkan pembayaran
                  </Button>
                )}
              </>
            )}
            {/* L3-02: the till's result buttons, in its order: secondary first, "Transaksi baru" last (on top on a phone). */}
            {outcome.kind === 'paid' && outcome.completed && (
              <ActionRow stacked>
                <Button width="auto" type="outline" color="light" onClick={() => setSharing(true)}>
                  Kirim struk WhatsApp
                </Button>
                <Button width="auto" type="outline" color="light" onClick={() => finish('paid', true)}>
                  Cetak struk
                </Button>
                <Button width="auto" onClick={() => finish('paid')}>
                  Transaksi baru
                </Button>
              </ActionRow>
            )}
            {outcome.kind === 'closed' && (
              <Button width="auto" className="w-full" onClick={() => finish('closed')}>
                {!own ? 'Tutup' : outcome.why === 'cancelled' ? 'Kembali ke keranjang' : 'Pilih cara bayar lain'}
              </Button>
            )}
          </div>
        </div>
      </Dialog>
      {confirm.dialog}
      {sharing && <WhatsappReceiptDialog saleId={id} onClose={() => setSharing(false)} />}
    </>
  )
}

function PaidRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-default-secondary">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  )
}

const RESUME_RETRY_MS = 5000
/** `api()` has no timeout of its own: a check that hangs counts as "no answer" and is asked again. */
const RESUME_TIMEOUT_MS = 10_000

const orNullAfter = <T,>(p: Promise<T>, ms: number): Promise<T | null> =>
  new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      () => {
        clearTimeout(t)
        resolve(null)
      },
    )
  })

/**
 * Asks pos-api about every sale the register still has to check (`toCheck` of `-pending.ts`: after a reload, or after
 * an answer that could not be used), one at a time, and hands each answer to `onDecision` (reviewed in
 * `resumeDecision`). It keeps asking every 5 s while any is left, also while the cashier went on with cash. What an
 * answer means for the memory and the cart is decided by the register, not here.
 */
export function useResumeChecks(ids: string[], onDecision: (saleId: string, d: ResumeDecision) => void): { retry: () => void } {
  const lost = useLost()
  const [attempt, setAttempt] = useState(0)
  const handler = useRef(onDecision)
  handler.current = onDecision
  const wanted = ids.join(',')
  useEffect(() => {
    if (!wanted) return
    let gone = false
    let timer: ReturnType<typeof setTimeout> | undefined
    void (async () => {
      for (const id of wanted.split(',')) {
        const answer = await orNullAfter(getSalePayment({ data: id }).catch(lost), RESUME_TIMEOUT_MS)
        if (gone) return
        handler.current(id, resumeDecision(answer))
        if (gone) return // the answer changed the list: the next run asks about the rest
      }
      timer = setTimeout(() => setAttempt((n) => n + 1), RESUME_RETRY_MS)
    })()
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [wanted, attempt])
  return { retry: () => setAttempt((n) => n + 1) }
}

/**
 * Blocks the register while a remembered sale is unchecked: no new online sale can start until it is. The buttons are
 * there from the start (a check that hangs must not block cash), and "Lanjut tunai saja" only puts this dialog aside:
 * the sale stays remembered and the check goes on.
 */
export function ResumeGate({ gate, onRetry, onAside }: { gate: 'none' | 'checking' | 'unreachable'; onRetry: () => void; onAside: () => void }) {
  if (gate === 'none') return null
  return (
    <Dialog open onOpenChange={() => undefined} dismissible={false} size="small" label="Memeriksa pembayaran sebelumnya">
      <div className="flex flex-col gap-3 p-6" role="status">
        <Text as="h2" variant="h5" weight="bold">
          Memeriksa pembayaran sebelumnya
        </Text>
        {gate === 'checking' ? (
          <div className="flex items-center gap-2 text-sm text-default-secondary">
            <Spinner size="sm" /> Mencari penjualan yang masih menunggu pembayaran…
          </div>
        ) : (
          <Alert variant="warning" size="small" role="alert">
            Penjualan sebelumnya belum bisa diperiksa (sambungan terputus). Kode bayarnya mungkin masih bisa dibayar,
            jadi penjualan online baru belum dibuka. Layar mencoba lagi sendiri.
          </Alert>
        )}
        <ActionRow>
          <Button width="auto" type="outline" color="light" onClick={onAside}>
            Lanjut tunai saja
          </Button>
          <Button width="auto" onClick={onRetry}>
            Coba lagi sekarang
          </Button>
        </ActionRow>
        <p className="text-xs text-default-secondary">
          Lanjut tunai saja: penjualan online ditahan, penjualan sebelumnya tetap ada di Menunggu, dan layar ini terus
          memeriksanya.
        </p>
      </div>
    </Dialog>
  )
}

/**
 * "Menunggu pembayaran": the sales of this till that still wait for a QRIS or VA payment, so a closed screen or a
 * second tablet can pick one up again (design 26, screen 13). Tapping one opens its waiting screen. Sales paid while
 * the till was off are in the sales history, not here.
 */
export function AwaitingList({
  open,
  onClose,
  onPick,
  durable = true,
}: {
  open: boolean
  onClose: () => void
  onPick: (p: SalePayment) => void
  /** false once the tab's storage failed (UMK-2052): a reload then forgets the sales in progress. */
  durable?: boolean
}) {
  const lost = useLost()
  const [state, setState] = useState<{ s: 'loading' } | { s: 'error'; failure: FailureLike } | { s: 'ready'; rows: AwaitingSale[] }>({ s: 'loading' })
  const [opening, setOpening] = useState<string | null>(null)
  const load = () => {
    setState({ s: 'loading' })
    loadAwaitingSales().then(
      (r) => setState(r.ok ? { s: 'ready', rows: r.data } : { s: 'error', failure: r.failure }),
      (e) => {
        lost(e)
        setState({ s: 'error', failure: { status: 0 } })
      },
    )
  }
  useEffect(() => {
    if (open) load()
  }, [open])
  async function pick(id: string) {
    if (opening) return
    setOpening(id)
    const r = await getSalePayment({ data: id }).catch(lost)
    setOpening(null)
    if (!r || !r.ok) return showError(r?.failure ?? { status: 0 }, { action: 'membuka penjualan menunggu', retry: () => void pick(id) })
    if (!keepPolling(r.data)) {
      notifySuccess(`${closedLabel(r.data.holdNumber)} sudah selesai atau ditutup`)
      return load()
    }
    onClose()
    onPick(r.data)
  }
  const now = Date.now()
  const tags = state.s === 'ready' ? holdDisambiguation(state.rows) : {}
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Menunggu pembayaran" size="medium">
      <div className="flex max-h-[80dvh] flex-col gap-3 overflow-y-auto px-6 pb-6">
        {!durable && (
          <Alert variant="warning" size="small" role="alert">
            {NOT_STORED_TEXT}
          </Alert>
        )}
        {state.s === 'loading' && (
          <div className="flex items-center gap-2 text-sm text-default-secondary" role="status">
            <Spinner size="sm" /> Memuat penjualan menunggu…
          </div>
        )}
        {state.s === 'error' && (
          <Alert variant="danger" size="small" role="alert" action={<Button type="outline" color="light" size="small" width="auto" onClick={load}>Coba lagi</Button>}>
            Penjualan menunggu belum bisa dimuat. Periksa sambungan lalu coba lagi.
          </Alert>
        )}
        {state.s === 'ready' && state.rows.length === 0 && (
          <StateView kind="qris" size="sm" title="Tidak ada penjualan yang menunggu">
            Penjualan QRIS atau VA yang belum dibayar muncul di sini.
          </StateView>
        )}
        {state.s === 'ready' &&
          state.rows.map((r) => (
            // R7-a3-02: a list row, not an action button, so it grows with its lines (the global Button rule fixes 44 px
            // and one line).
            <button
              key={r.id}
              type="button"
              className="flex min-h-11 w-full items-center justify-between gap-3 rounded-[12px] border border-border-light p-3 text-left hover:bg-weak-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-default-brand disabled:cursor-not-allowed disabled:opacity-60"
              disabled={opening !== null}
              aria-busy={opening === r.id || undefined}
              onClick={() => void pick(r.id)}
            >
              <span className="min-w-0 break-words">
                <b>{holdLabel(r.holdNumber)}</b>
                {r.method ? <span className="text-sm font-normal"> · {r.method}</span> : null}
                {awaitingContents(r) && <span className="block truncate text-sm font-normal">{awaitingContents(r)}</span>}
                <span className="block text-xs text-default-secondary">
                  {rupiah(r.amountDue)} · {waitingFor(r.createdAt, now)}
                  {tags[r.id] ? ` · ${tags[r.id]}` : ''}
                  {!r.mine ? ' · kasir lain' : ''}
                </span>
              </span>
              {opening === r.id ? (
                <Spinner size="sm" label="Membuka" />
              ) : (
                <Badge color="warning">
                  Menunggu
                </Badge>
              )}
            </button>
          ))}
        <p className="text-xs text-default-secondary">Ketuk untuk melanjutkan atau mengecek pembayarannya.</p>
      </div>
    </Dialog>
  )
}
