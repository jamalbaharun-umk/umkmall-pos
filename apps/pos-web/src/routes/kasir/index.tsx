import { createFileRoute, Link, useNavigate, useRouter } from '@tanstack/react-router'
import {
  Alert,
  Badge,
  Button,
  Card,
  CartBar,
  Chip,
  Dialog,
  Icon,
  MenuTile,
  Select,
  Spinner,
  Tabs,
  TabsList,
  TabsTrigger,
  Text,
  TextField,
} from '@lapak/ui'
import { useEffect, useMemo, useState, useRef } from 'react'
import { notifySuccess, showError } from '@/lib/feedback'
import { isVaMethod } from '@/lib/online-payments'
import { AppPrintStatus } from './-app-print-status'
import { saveProduct, type ProductInput } from '../catalog/-api'
import { act, Empty, ErrorText, LoadError, Pending, rupiah } from '@/components/pos-page'
import { Illustration, StateView } from '@/components/illustration'
import { useActorId, useCan, useIsCashier, useIsHelper, useIsOwner, useSolo } from '@/components/shell'
import { deviceStore } from '@/lib/outbox'
import { markWarm, scopedStore, warmIsFresh } from '@/lib/scoped-store'
import { refreshTillCopy, refreshTillCopyOnOpen } from '@/lib/offline-shell'
import { canQueueSale, nextLocalNumber, ONLINE_NEEDS_SIGNAL, PIN_LATER_TEXT, queuedSale, saleOutbox } from './-sale-outbox'
import { OtherDeviceBanner } from './-other-device-banner'
import { QueuedSalesChip, SALE_OUTBOX_CHANGED, SaleOutboxPanel } from './-sale-outbox-panel'
import { WhatsappReceiptDialog } from '@/components/whatsapp-dialogs'
import {
  createSale,
  type SaleInput,
  type CreditLimitRefusal,
  type LastClosing,
  loadMemberCredit,
  loadOfflineSnapshot,
  pickMembers,
  holdCart,
  takeHold,
  loadCashier,
  openShift,
  quoteCart,
  type MemberOption,
  type PaymentMethod,
  type Product,
} from './-api'
import { formatMoneyInput, moneyTextError, moneyValue, readMoney } from '@/lib/money-input'
import { ScrollCue } from '@/components/scroll-cue'
import { SCROLL_TABS } from '@/lib/scroll-row'
import { MoneyPreview, MoneyShortcuts } from '@/components/money-shortcuts'
import { MAX_OPENING_CASH, needsExtraCheck } from '@/lib/money-out'
import { MemberRow, VoucherRow, type AppliedVoucher } from './-u7'
import { DebtNotice, KasbonSummary, LimitScreen, type CreditState } from './-kasbon-panel'
import { DOWN_PAYMENT_TEXT, downPaymentForMax, downPaymentText, downPaymentProblem, dueDaysError, dueText, newKasbon } from './-kasbon'
import { keepCredit, keepCredits, keptCredit, localLimitRefusal, queuedKasbonOf } from './-credit-cache'
import { keepMembers } from './-member-cache'
import { HoldRow } from './-holds'
import { holdTapFor, openedNotice } from './-holds-helpers'
import { CatalogOrdersRow } from './-pesanan-row'
import { addUnloaded, droppedCount, droppedNotice, linesToKeep, mergeRestored, NO_UNLOADED, readCart, restoreCart, unloadedPart, unloadedText, writeCart, type UnloadedLines } from './-cart'
import { INGREDIENT_SHORT_TITLE, ingredientShortDescription, overStock, overStockMessage, soldOutMessage, stockLabel, stockState } from './-stock'
import {
  addEntry,
  baseQtyInCart,
  cartSignature,
  entryKey,
  needsUnitPicker,
  priceEntries,
  requestLines,
  savedLines,
  savingsNote,
  setEntryExtras,
  setEntryQty,
  stockLines,
  subtotalOf,
  unitLabel,
  baseEquivalent,
  wholesaleHints,
  type CartEntry,
  type Quote,
  canProceedToPayment,
  totalBreakdown,
} from './-helpers'
import {
  confirmButtonLabel,
  isStaticQris,
  hiddenOnlineNote,
  offeredMethods,
  payStepOf,
  qrisScanHint,
  edcHint,
  edcCodeError,
  edcCodeToSend,
  qrisSrc,
  saleTitle,
  bankError,
  bankToSend,
  banksFor,
  bankRefusalText,
  QRIS_LOAD_ERROR,
  QRIS_NO_BANK_CHECK,
  type Bank,
} from './-pay-step'
import { getSalePayment, loadAwaitingSales } from './-online-api'
import { loadNewPrices } from '../usulan/-api'
import { SinceNotices } from './-since-notices'
import { AdminPinReminder } from './-approver-fields'
import { UnpricedReminder } from './-unpriced-reminder'
import { AwaitingList, OnlineWait, ResumeGate, useResumeChecks, type OnlineFinish } from './-online-pay'
import { closedLabel, holdLabel, keepPolling, parsePayment, receiptLabel, saleFailure, type ResumeDecision, type SalePayment } from './-online'
import { sourceToSend, type BuyerSource } from './-buyer-source'
import { BuyerSourceRow } from './-buyer-source-row'
import {
  canAck,
  finishPlan,
  FORGOTTEN_NOTICE,
  gateOf,
  HELD_SAME_TEXT,
  HELD_STOCK_HINT,
  heldBank,
  holdsStock,
  isOwn,
  NO_ANSWER_TEXT,
  NOT_STORED_TEXT,
  onlineBlocked,
  orderNotice,
  OWN_SALE_OPEN_TEXT,
  paidBy,
  RECORDED_TEXT,
  recordedDescription,
  REQUEST_OUT_TEXT,
  requestOut,
  resumePlan,
  saleAnswerEvent,
  toCheck,
  unseenCompletion,
  type PaidSaleInfo,
  type PendingEvent,
  type SaleAnswer,
  WAITING_ANSWER_HINT,
} from './-pending'
import { usePending, type PendingHandle } from './-pending-store'
import { useLost } from './-use-lost'
import { cashRounding, numpadEdit, parseRupiah, quickAmounts } from './-money'
import { DiscountDialog, type DiscountTarget } from './-discount-dialog'
import { VariantPicker } from './-variant-picker'
import { MethodCards } from './-method-cards'
import { VariantTile } from './-variant-tile'
import { matchesWords, tilesOf, type Tile } from './-variant-tiles'
import { ALL_CATEGORIES, deviceCatalogNote, isBrowsingFirstPage, missingIds, searchFailureText, shownLabel, type TillCategory } from './-catalog'
import { CatalogMore, offlineNow } from './-catalog-ui'
import { useTillCatalog } from './-use-till-catalog'
import { QuickProductDialog } from './-quick-product-dialog'
import {
  breakdown,
  discountFields,
  discountLabel,
  lineDiscountState,
  pruneDiscounts,
  type LineDiscount,
} from './-discount'
import { ActionRow } from '@/components/action-row'
import { CloseYesterday } from './-close-yesterday'
import { QtyStepper, UnitPicker } from './-line-fields'
import { OptionsSheet } from './-options-sheet'
import { groupsOf, noteLine, optionsLine, type ChosenOption } from './-menu-options'
import { tillFeatures, useTillResto } from './-use-till-resto'
import { asksGroups } from './-menu-options'
import { OJOL_NEEDS_SIGNAL, OjolAppSheet, OjolPay, OrderDetails, OrderTypeSegment } from './-order-bar'
import {
  appLabel,
  currentOrder,
  isOjol,
  needsApp,
  NO_ORDER,
  offeredTypes,
  orderFields,
  orderText,
  priceSignature,
  showsSegment,
  startOrder,
  type OrderChoice,
  type OrderFields,
} from './-order-type'
import { HelperTill } from './-helper-till'
import { CloseHandoverDialog, HandoverButton } from './-handover'
import { OpeningCard } from './-opening-card'
import { LeaveTillButton } from './-cashier-switch'
import { BarcodeScanSheet, canShowScan, primeBeep, useScanSupport } from '@/components/barcode-scanner'
import {
  addedResult,
  createDedupe,
  createKeyBurst,
  looksLikeTypedBarcode,
  soldOutResult,
  unknownResult,
  unknownTypedText,
  type ScanResult,
} from '@/lib/barcode-scan'
import { GuideButton } from '@/components/guide'
import { useHydrated } from '@/lib/use-hydrated'
import { DailyTargetCard } from '../ringkasan/-panels'

// Lakasir's classic cashier (/member/cashier, not PosV2), full screen: product grid with search and category tabs on
// the left, "Orders details" on the right, then the payment modal (method, quick amounts, numpad, "Pay it") and the
// success modal (change, Print).
export const Route = createFileRoute('/kasir/')({
  // `?menunggu=daftar` opens the waiting list, `?menunggu=<sale id>` that sale's waiting screen (the shift close links here).
  // `?pembantu=akhiri`: back from the sign-in that ends a handover on a lost device (UMK-2124).
  // `?pesanan=daftar` opens the catalogue's "Pesanan masuk" (G2b, the Dasbor card links here).
  validateSearch: (s: Record<string, unknown>): { menunggu?: string; pembantu?: 'akhiri'; pesanan?: 'daftar' } => ({
    menunggu: typeof s.menunggu === 'string' && /^(daftar|[0-9a-f-]{36})$/i.test(s.menunggu) ? s.menunggu : undefined,
    pembantu: s.pembantu === 'akhiri' ? 'akhiri' : undefined,
    pesanan: s.pesanan === 'daftar' ? 'daftar' : undefined,
  }),
  loader: () => loadCashier(),
  component: CashierPage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

function CashierPage() {
  const { shift, lastClosing, pinRequired, products, productsTotal, categories, taxBps, buyerSourceEnabled, methods, qris, chargeable, onlineUnavailable, banks } = Route.useLoaderData()
  const { menunggu, pembantu, pesanan } = Route.useSearch()
  const helper = useIsHelper()
  const owner = useIsOwner()
  useEffect(refreshTillCopyOnOpen, []) // off-till-08: keep this device's offline copy of the till current (once)
  // UMK-2124: a helper session gets the sales-only till, whatever the shift (pos-api refuses a sale without one).
  if (helper) return <HelperTill hasShift={shift !== null} products={products} productsTotal={productsTotal} taxBps={taxBps} methods={methods} qris={qris} />
  return (
    <>
      {shift ? (
        <Register products={products} productsTotal={productsTotal} categories={categories} taxBps={taxBps} buyerSourceEnabled={buyerSourceEnabled} methods={methods} qris={qris} chargeable={chargeable} onlineUnavailable={onlineUnavailable} banks={banks} pinRequired={pinRequired} shift={shift} open={menunggu} orders={pesanan === 'daftar'} />
      ) : (
        <OpenShift last={lastClosing} />
      )}
      <CloseHandoverDialog open={owner && pembantu === 'akhiri'} />
    </>
  )
}

function OpenShift({ last }: { last: LastClosing | null }) {
  const router = useRouter()
  // A cashier's dashboard is not theirs to open; the one way out is handing the till to the right cashier.
  const cashier = useIsCashier()
  const [cash, setCash] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  // Above Rp10 jt one more tick: a zero too many must not become the drawer's opening amount (F4-08).
  const [bigOk, setBigOk] = useState(false)
  const lock = useRef(false) // state lags a burst of clicks; the ref does not
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (lock.current) return
    // a1-16: an owner may leave it empty and start at Rp0; a cashier's count is still asked for.
    if (!cash.trim() && cashier) return setError('Wajib diisi (isi 0 bila laci kosong)')
    const letters = moneyTextError(cash)
    if (letters) return setError(letters)
    const amount = cash.trim() ? moneyValue(cash) : 0
    // R8-03: pos-api's cap for an opening amount, said before the round trip.
    if (amount > MAX_OPENING_CASH) return setError('Uang awal di laci paling banyak Rp100.000.000. Periksa lagi angkanya.')
    if (needsExtraCheck(amount) && !bigOk) return setError('Jumlahnya besar. Centang "Jumlahnya sudah benar" dulu.')
    lock.current = true
    setBusy(true)
    setError(undefined)
    const r = await act(() => openShift({ data: amount }), 'Kasir dibuka. Selamat berjualan!', 'membuka kasir')
    lock.current = false
    setBusy(false)
    if (!r.ok) return setError(r.errors.openingCash ?? r.error)
    await router.invalidate()
    refreshTillCopy() // R9-a4-01: an offline reload must open the till, not "Buka kasir hari ini" again
  }
  return (
    <main className="flex min-h-svh items-center justify-center bg-default-secondary p-4">
      <Card className="w-full max-w-md" padding="large">
        <OtherDeviceBanner />
        <Text as="h1" variant="h4" weight="bold">
          Buka kasir hari ini
        </Text>
        <p className="mt-1 text-sm text-default-secondary">
          Hitung uang yang ada di laci sekarang, lalu ketik jumlahnya. Laci kosong? Isi 0.
        </p>
        <form onSubmit={submit} noValidate className="mt-5 space-y-4">
          <TextField
            label="Uang di laci sekarang (boleh 0)"
            required={cashier}
            prefix="Rp"
            inputMode="text"
            value={cash}
            onChange={(e) => {
              setCash(formatMoneyInput(e.target.value, cash))
              setError(undefined)
            }}
            error={error ?? moneyTextError(cash)}
            placeholder="0"
            autoFocus
          />
          <MoneyShortcuts value={cash} onChange={(t) => { setCash(t); setError(undefined) }} />
          {last && (
            <div className="space-y-1 rounded-lg bg-default-secondary p-3 text-sm">
              <p>
                Laci terakhir ditutup {rupiah(last.countedCash)} oleh {last.closedBy}.
              </p>
              {cash.trim() !== '' && !Number.isNaN(moneyValue(cash)) && moneyValue(cash) !== last.countedCash && (
                <p className="font-semibold text-default-warning">Beda dari hitungan terakhir. Pastikan Anda sudah menghitung.</p>
              )}
              <button type="button" className="min-h-11 text-default-brand hover:underline" onClick={() => { setCash(String(last.countedCash)); setError(undefined) }}>
                Pakai {rupiah(last.countedCash)}
              </button>
            </div>
          )}
          {cash.trim() !== '' && !Number.isNaN(moneyValue(cash)) && needsExtraCheck(moneyValue(cash)) && (
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="size-5" checked={bigOk} onChange={(e) => setBigOk(e.target.checked)} />
              Jumlahnya sudah benar
            </label>
          )}
          <Button htmlType="submit" width="full" size="large" isLoading={busy}>
            Buka kasir
          </Button>
          {!cashier && (
            <Button asChild type="text" width="full">
              <Link to="/">Kembali ke dasbor</Link>
            </Button>
          )}
        </form>
        {/* Outside the shift form: a form cannot hold another. */}
        {cashier && (
          <div className="mt-2 flex justify-center">
            <LeaveTillButton leave="kasir" size="medium" />
          </div>
        )}
      </Card>
    </main>
  )
}

type CartLine = CartEntry<Product>

type Qris = { configured: boolean; version: string }

function Register({
  products,
  productsTotal,
  categories: firstCategories,
  taxBps,
  buyerSourceEnabled,
  methods,
  qris,
  chargeable,
  onlineUnavailable,
  banks,
  pinRequired,
  shift,
  open: openWaiting,
  orders: openOrders,
}: {
  /** Plan 2026-12-04-001: the first page of what the till sells, how many there are in all, and the categories. */
  products: Product[]
  productsTotal: number
  categories: TillCategory[]
  taxBps: number
  methods: PaymentMethod[]
  qris: Qris
  /** UMK-1991: the gateway methods the store may charge now; an online method not in it is not offered. */
  chargeable: string[]
  /** payment-api gave no answer when the methods were read (so a missing online method is not "belum aktif"). */
  onlineUnavailable: boolean
  /** UMK-2037: by gateway method, the banks to choose from before a virtual account is made. */
  banks: Record<string, Bank[]>
  /** UMK-2123: false for a solo owner, whose discount above 30% needs no PIN. */
  pinRequired: boolean
  /** V3-08: the store asks "Pembeli tahu dari" on the pay screen. */
  buyerSourceEnabled: boolean
  /** The open shift: its day and sales for "Tutup kemarin dulu" (UMK-2122). */
  shift: { id: string; openedAt: string; revenue?: number; openingCash: number; openedAutomatically?: boolean; openingCheckedAt?: string | null }
  /** `?menunggu=` of the URL: `daftar` opens the waiting list, a sale id opens that sale (the shift close links here). */
  open?: string
  /** `?pesanan=daftar`: open "Pesanan masuk" at once (G2b). */
  orders?: boolean
}) {
  const router = useRouter()
  const solo = useSolo()
  const owner = useIsOwner()
  const cashier = useIsCashier()
  const catalog = useTillCatalog({ first: products, firstTotal: productsTotal, categories: firstCategories, actorId: useActorId() })
  const { q, setQ, category, setCategory, shown } = catalog
  const [cart, setCart] = useState<CartLine[]>([])
  // G2a: products whose price changed in the last 24 hours carry "Harga baru" (design 84). Unread offline: no tag.
  const [newPrices, setNewPrices] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    let live = true
    void loadNewPrices()
      .then((ids) => live && setNewPrices(new Set(ids)))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  const [picking, setPicking] = useState<Product>()
  // UMK-2385 design 75: the item whose menu choices and note are being asked, or the cart line being changed.
  const resto = useTillResto()
  const feats = tillFeatures(resto)
  // UMK-2385 design 76: the order type, chosen above the menu; a new order starts at the owner's starting type.
  const [orderState, setOrder] = useState<OrderChoice>(NO_ORDER)
  const order = currentOrder(orderState.type ? orderState : startOrder(resto.settings), resto.settings)
  const [askingApp, setAskingApp] = useState(false)
  // An ojol order names its app before it is paid.
  const startPay = () => (needsApp(order) ? setAskingApp(true) : setPaying(true))
  const [choosing, setChoosing] = useState<{ product: Product; key?: string; options?: ChosenOption[]; note?: string }>()
  const groupsFor = (product: Product) => (asksGroups(feats.options, product) ? groupsOf(resto.menu, product.id) : [])
  const groupsForLine = (c: { product: Product; key?: string }) => {
    const line = c.key ? cart.find((l) => entryKey(l) === c.key) : undefined
    return line && line.unit !== null ? [] : groupsFor(c.product)
  }
  const [note, setNote] = useState('')
  const [editingNote, setEditingNote] = useState(false)
  const [paying, setPaying] = useState(false)
  const [soldOut, setSoldOut] = useState<string>()
  // a7-02: the empty product is cooked in Produksi; the owner gets a way there.
  const [soldOutProduce, setSoldOutProduce] = useState(false)
  // Legacy data: a plain tracked product at 0 offers "Isi stok" and "Jual tanpa stok" for whoever manages the catalog.
  const [soldOutPlain, setSoldOutPlain] = useState<Product>()
  const [untracking, setUntracking] = useState(false)
  const [paid, setPaid] = useState<PaidSale>()
  // UMK-1991: a PG sale waits for its payment on its own screen; a reload brings the screen back. Which sales are
  // remembered, which one is the cart's own and which Idempotency-Key the next sale sends is all in `-pending.ts`:
  // this screen only dispatches what happened and reads the state. `payments` is what pos-api last said of each.
  const pend = usePending()
  const [payments, setPayments] = useState<Record<string, SalePayment>>({})
  const [listing, setListing] = useState(false)
  // a3-05: how many sales wait for a payment, on the "Menunggu" button; read again when the list closes and when a
  // waiting screen ends. A failed read shows no number rather than a wrong one.
  const [awaitingCount, setAwaitingCount] = useState<number | null>(null)
  const countAwaiting = () =>
    void loadAwaitingSales().then(
      (r) => setAwaitingCount(r.ok ? r.data.length : null),
      () => setAwaitingCount(null),
    )
  useEffect(() => {
    if (!listing) countAwaiting()
  }, [listing, Object.keys(payments).length])
  const navigate = useNavigate()
  const lostOpen = useLost()
  // A link from the shift close (UMK-2044): open what it names once, then drop the parameter so a reload does not repeat it.
  useEffect(() => {
    if (!openWaiting) return
    void navigate({ to: '/kasir', search: {}, replace: true })
    if (openWaiting === 'daftar') return setListing(true)
    void getSalePayment({ data: openWaiting })
      .catch(lostOpen)
      .then((r) => {
        if (!r || !r.ok) return showError(r?.failure ?? { status: 0 }, { action: 'membuka penjualan menunggu' })
        if (!keepPolling(r.data)) return notifySuccess(`${closedLabel(r.data.holdNumber)} sudah selesai atau ditutup`)
        track(r.data, { type: 'sale_picked', saleId: r.data.saleId })
      })
  }, [openWaiting])
  const onScreen = pend.state.showing ? payments[pend.state.showing] : undefined
  const online = onScreen ? { payment: onScreen, own: isOwn(pend.state, onScreen.saleId) } : null
  /** One sale becomes known together with its payment: the screen can never show a sale it has no payment of. */
  const known = useRef<Record<string, SalePayment>>({})
  const track = (payment: SalePayment, ev: PendingEvent) => {
    known.current = { ...known.current, [payment.saleId]: payment }
    setPayments(known.current)
    pend.dispatch(ev)
  }
  // A sale that should be on screen but has no payment here (it cannot happen through `track`): ask pos-api again.
  // Both are read when the effect runs, not from the render that scheduled it: the store and this screen's state do
  // not always land in the same render, and an older render would call a sale "unreachable" that is not.
  useEffect(() => {
    const id = pend.current().showing
    if (id && !known.current[id]) pend.dispatch({ type: 'resume_answered', saleId: id, result: 'retry' })
  }, [pend.state.showing, payments])
  // UMK-1990: line discounts, by cart line key; only an actor with sales.price_override gives one (pos-api: 403).
  const canDiscount = useCan('sales.price_override')
  // UMK-2130 "Produk cepat": only an actor who may manage the catalog makes one from the till (pos-api: 403).
  const canQuick = useCan('catalog.manage')
  const [quickOpen, setQuickOpen] = useState(false)
  // UMK-1986 camera scan: the sheet, and the barcode a quick product is made for (an unknown scanned code).
  const scanSupport = useScanSupport()
  const [scanOpen, setScanOpen] = useState(false)
  const [quickBarcode, setQuickBarcode] = useState<string>()
  const [discounts, setDiscounts] = useState<Record<string, LineDiscount>>({})
  const [discounting, setDiscounting] = useState<DiscountTarget>()
  const [member, setMember] = useState<MemberOption | null>(null)
  const [voucher, setVoucher] = useState<AppliedVoucher | null>(null)
  // V3-08 (g68-02): the buyer source belongs to the order, so closing the pay sheet or holding the cart keeps it.
  const [buyerSource, setBuyerSource] = useState<BuyerSource | null>(null)
  // The open bill is kept per tab while the cashier visits other pages; restored once on mount (after hydration).
  const [restored, setRestored] = useState(false)
  // PR 255 review: lines whose products could not be loaded (server error or no answer) are kept, never dropped.
  const [unloaded, setUnloaded] = useState<UnloadedLines>(NO_UNLOADED)
  const [reloading, setReloading] = useState(false)
  useEffect(() => {
    let live = true
    const raw = readCart()
    // Plan 2026-12-04-001 D5: a line whose product is past the first page is resolved before the cart comes back.
    const lines = (raw as { lines?: unknown } | null)?.lines
    const missing = missingIds(lines, catalog.knownNow())
    void catalog
      .resolve(missing)
      .catch(() => ({ unloaded: missing }))
      .then(({ unloaded: waiting }) => {
        if (!live) return
        const waitingPart = unloadedPart(raw, waiting)
        if (waiting.length) setUnloaded((u) => addUnloaded(u, waitingPart))
        const saved = restoreCart(raw, [...products, ...catalog.knownNow().values()])
        const dropped = droppedCount(raw, saved.lines.length, waitingPart.lines.length)
        if (dropped > 0) notifySuccess(droppedNotice(dropped))
        // A line tapped while the products were being resolved stays; the saved lines come back around it.
        if (saved.lines.length) setCart((c) => mergeRestored(saved.lines, c))
        if (saved.note) setNote((n) => n || saved.note)
        setDiscounts((d) => ({ ...saved.discounts, ...d }))
        setBuyerSource((b) => b ?? saved.buyerSource)
        setRestored(true)
      })
    return () => {
      live = false
    }
  }, [])
  // A removed line takes its discount with it (not before the restore: the first render's empty cart would drop them).
  const keys = cart.map(entryKey)
  useEffect(() => {
    if (restored) setDiscounts((d) => pruneDiscounts(d, keys))
    // g68b-01: the last line removed ends the order, so its buyer source goes too; the next buyer starts unasked.
    if (restored && keys.length === 0) setBuyerSource(null)
  }, [restored, keys.join('|')])
  // Kind and value only: a PIN approval never leaves this screen's memory.
  const savedDiscounts = Object.fromEntries(Object.entries(discounts).map(([k, d]) => [k, { kind: d.kind, value: d.value }]))
  useEffect(() => {
    if (restored)
      writeCart({
        lines: linesToKeep(savedLines(cart), unloaded),
        note,
        discounts: { ...unloaded.discounts, ...savedDiscounts },
        buyerSource,
      })
  }, [restored, cart, note, JSON.stringify(savedDiscounts), buyerSource, unloaded])
  /** "Muat ulang": the waiting lines are asked again; loaded ones join the cart, the rest keep waiting. */
  const reloadUnloaded = async () => {
    const waiting = unloaded
    setReloading(true)
    const ids = [...new Set(waiting.lines.map((l) => l.productId))]
    const r = await catalog.resolve(ids).catch(() => ({ unloaded: ids }))
    setReloading(false)
    const back = restoreCart({ lines: waiting.lines, note: '', discounts: waiting.discounts }, [...products, ...catalog.knownNow().values()])
    if (back.lines.length) setCart((c) => mergeRestored(back.lines, c))
    setDiscounts((d) => ({ ...back.discounts, ...d }))
    setUnloaded(unloadedPart(waiting, r.unloaded))
    if (r.unloaded.length) showError({ status: 0 }, { action: 'memuat barang keranjang', retry: () => void reloadUnloaded() })
    else notifySuccess(back.lines.length ? `${back.lines.length} barang masuk lagi ke keranjang` : 'Barang yang tersisa sudah tidak dijual')
  }
  // The cashier changed the order (not the first render, nor the restore after a reload): the reducer decides whether
  // that is another sale. The Idempotency-Key is never made or kept here.
  const orderSig = JSON.stringify([savedLines(cart), note, member?.id ?? null, voucher?.code ?? null, discounts])
  const lastOrderSig = useRef<string | null>(null)
  useEffect(() => {
    if (!restored) return
    if (lastOrderSig.current !== null && lastOrderSig.current !== orderSig) pend.dispatch({ type: 'cart_edited' })
    lastOrderSig.current = orderSig
  }, [restored, orderSig])
  // A paid answer for the cart's own key finishes this screen, also when the request was sent from a screen that is
  // gone by now (UMK-2048): the answer lands in the tab's one store, and every register that opened before it reacts.
  // One that arrived while the cashier was away (no register mounted) is still unseen when the register opens: the
  // receipt and change are shown then, and the cart is cleared (UMK-2053).
  useEffect(() => {
    if (!restored) return
    const done = unseenCompletion(pend.current())
    if (!done) return
    pend.dispatch({ type: 'completed_seen' })
    void router.invalidate() // fresh prices and products for the next order
    if (done.clearCart) {
      clearOrder()
      setPaying(false)
    }
    if (done.sale) setPaid(done.sale)
  }, [restored, pend.state.completed?.seq])
  const clearOrder = () => {
    setCart([])
    setUnloaded(NO_UNLOADED)
    setNote('')
    setMember(null)
    setVoucher(null)
    setDiscounts({})
    setBuyerSource(null)
    setOrder(NO_ORDER) // the next order starts at the owner's starting type again
  }
  // UMK-2155: put the cart aside on the server (no stock, no sale) and start a new one; open one again.
  const holdTap = useRef<{ sig: string; key: string } | null>(null)
  const holdThisCart = async () => {
    const body = {
      // Lines still waiting to load go with the hold, so putting the cart aside never loses them.
      lines: linesToKeep(savedLines(cart), unloaded),
      note,
      discounts: { ...unloaded.discounts, ...savedDiscounts },
      memberId: member?.id ?? null,
      voucherCode: voucher?.code ?? null,
      buyerSource,
    }
    // The same cart tapped again after a lost answer keeps its key (one hold); a changed cart gets a new one.
    holdTap.current = holdTapFor(holdTap.current, body)
    const res = await holdCart({
      data: { ...body, key: holdTap.current.key },
    }).catch(() => ({ ok: false as const, status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }))
    if (!res.ok) {
      showError(res, { action: 'menahan keranjang', fallback: 'Keranjang belum bisa ditahan. Isinya tetap ada.' })
      return false
    }
    holdTap.current = null
    clearOrder()
    notifySuccess(`Keranjang ${res.data.number} ditahan`)
    return true
  }
  const openHold = async (id: string) => {
    const res = await takeHold({ data: id }).catch(() => ({ ok: false as const, status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }))
    if (!res.ok) {
      showError(res, { action: 'membuka keranjang ditahan', fallback: 'Keranjang ditahan belum bisa dibuka.' })
      return false
    }
    const taken = res.data
    // D5: a held product past the first page is asked of pos-api (or the device) first.
    const missing = missingIds(taken.cart.lines, catalog.knownNow())
    const known = await catalog.resolve(missing).catch(() => ({ products: [] as Product[], unloaded: missing }))
    const back = restoreCart(taken.cart, [...products, ...catalog.knownNow().values(), ...known.products])
    // A held line whose product could not be loaded waits with the cart instead of being lost with the taken hold.
    setUnloaded((u) => addUnloaded(u, unloadedPart(taken.cart, known.unloaded)))
    setCart(back.lines)
    setNote(back.note)
    setDiscounts(back.discounts)
    setMember(taken.member)
    // F2-02: the voucher comes back with its code; the voucher row checks it against the reopened cart at once and
    // removes it with a reason when it no longer applies.
    setVoucher(taken.cart.voucherCode ? { code: taken.cart.voucherCode, discount: 0 } : null)
    setBuyerSource(taken.cart.buyerSource ?? null)
    notifySuccess(openedNotice(taken.number, back.lines.length, taken.cart.lines.length))
    return true
  }
  // The answers about the sales that had to be checked (after a reload, or put aside): a completed one is rung up (its
  // order leaves the cart only when the cart is still its order, and its receipt is offered), an ended one only says so.
  const onResume = (saleId: string, d: ResumeDecision) => {
    const plan = resumePlan(pend.current(), saleId, d.do)
    if (d.do === 'wait') return track(d.payment, { type: 'resume_answered', saleId, result: 'wait' })
    pend.dispatch({ type: 'resume_answered', saleId, result: d.do })
    if (!plan.known || d.do === 'retry') return
    void router.invalidate()
    // Not this account's sale (pos-api hides another cashier's sale as 404), or gone: said once, never silently dropped.
    if (d.do === 'forget') showError({ status: 404 }, { action: 'memeriksa penjualan sebelumnya' }, () => FORGOTTEN_NOTICE)
    if (d.do === 'completed') {
      if (plan.clearCart) {
        clearOrder()
        setPaying(false)
      }
      setPaid({
        id: d.saleId,
        change: null,
        receivableRest: null,
        receiptNumber: d.receiptNumber,
        amount: d.amount,
        method: d.paymentMethodName,
      })
    }
    if (d.do === 'ended')
      notifySuccess(
        d.reversed
          ? `${receiptLabel(d.receiptNumber)} sudah dibatalkan dan dananya dikembalikan selagi kasir ini terputus. Lihat di Riwayat.`
          : `${closedLabel(d.holdNumber)} sudah ditutup tanpa pembayaran. Stok kembali.`,
      )
  }
  const checks = useResumeChecks(toCheck(pend.state), onResume)

  const categories = catalog.categories
  // UMK-2163: a product's sizes and colours share one tile; tapping it opens the picker.
  const tiles = useMemo(() => tilesOf(feats.bundles ? shown : shown.filter((p) => p.type !== 'bundle')), [shown, feats.bundles])
  const [variantTile, setVariantTile] = useState<{ groupId: string; name: string }>()
  // D6: the open tile's rows, wherever they sit in the list (the tile's own rows until pos-api answers).
  const [variantRows, setVariantRows] = useState<Product[]>([])
  const openVariantTile = (t: Extract<Tile, { kind: 'group' }>) => {
    setVariantRows(t.variants)
    setVariantTile({ groupId: t.groupId, name: t.name })
    void catalog.variantRows(t.groupId, t.variants).then((rows) => setVariantRows(rows.length ? rows : t.variants))
  }

  // UMK-1985: pos-api prices the cart (unit price, wholesale tier). The quote follows the cart after a short pause;
  // until it answers, lines show the unit's list price. A quote of an older cart is never used.
  const [quote, setQuote] = useState<{ sig: string; quote: Quote }>()
  // r8-03: keep the customers while there is signal, so a kasbon can be started on a till that opens without it: every
  // customer with a limit or a balance and the newest ones, name, code, limit and balance (the server checks again
  // when the sale is sent). Paged in the background; a failure just stops the warm-up.
  const warmActor = useActorId()
  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    const kept = scopedStore(deviceStore(), warmActor)
    if (!kept || warmIsFresh(kept)) return
    let live = true
    void (async () => {
      try {
        let after = ''
        for (let page = 0; page < 50 && live; page++) {
          const r = await loadOfflineSnapshot({ data: after })
          const store = kept
          keepMembers(store, r.data.map(({ id, name, code }) => ({ id, name, code })))
          keepCredits(
            store,
            r.data.map((m) => ({
              id: m.id,
              credit: { owed: m.owed, overdueDays: m.overdueDays, creditLimit: m.creditLimit, defaultDueDays: m.defaultDueDays },
            })),
          )
          if (!r.next) break
          after = r.next
        }
        keepMembers(kept, await pickMembers({ data: '' }))
        if (live) markWarm(kept)
      } catch {
        // no signal or a refusal: what was kept so far stays
      }
    })()
    return () => {
      live = false
    }
  }, [warmActor])
  const [quoteState, setQuoteState] = useState<'idle' | 'loading' | 'error' | 'offline'>('idle')
  const [quoteTry, setQuoteTry] = useState(0) // bumped by "Coba lagi" to ask the server again
  // The quote prices the lines at the server's unit and tier price; the discount of each line is computed on that
  // (the same rule as pos-api) and sent with it, so the server checks it too. One that no longer fits is not sent.
  const listPriced = priceEntries(cart, quote?.sig ? quote.quote : null)
  const quoteLines = requestLines(cart).map((l, i) => {
    const d = discounts[entryKey(cart[i])]
    return lineDiscountState(listPriced[i].lineTotal, d, cart[i].qty, pinRequired).problem ? l : { ...l, ...discountFields(d, false) }
  })
  const sig = cartSignature(cart) + JSON.stringify(quoteLines) + (member?.id ?? '') + priceSignature(order)
  useEffect(() => {
    if (cart.length === 0) {
      setQuote(undefined)
      setQuoteState('idle')
      return
    }
    let stale = false
    setQuoteState('loading')
    const t = setTimeout(() => {
      quoteCart({ data: { lines: quoteLines, memberId: member?.id, orderType: isOjol(order) ? 'ojol' : undefined } })
        .then((r) => {
          if (stale) return
          if (r.ok) setQuote({ sig, quote: r.data })
          // status 0: no answer at all (no signal), not a refusal: the cart goes on at list price (off-till-01).
          setQuoteState(r.ok ? 'idle' : r.status === 0 ? 'offline' : 'error')
        })
        // A rejected call is a lost connection (a sign-in redirect is thrown through by the server function itself).
        .catch(() => !stale && setQuoteState(navigator.onLine ? 'error' : 'offline'))
    }, 250)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [sig, quoteTry])
  // Off-till-01: back online, the cart is priced by the server again without a tap on "Coba lagi".
  useEffect(() => {
    const again = () => setQuoteTry((n) => n + 1)
    window.addEventListener('online', again)
    return () => window.removeEventListener('online', again)
  }, [])
  const current = quote?.sig === sig ? quote.quote : null
  const priced = priceEntries(cart, current)
  const hints = wholesaleHints(cart, current)
  const subtotal = subtotalOf(priced)
  const lineStates = priced.map((pl, i) =>
    lineDiscountState(pl.lineTotal, discounts[entryKey(cart[i])], cart[i].qty, pinRequired),
  )
  const lineDiscount = lineStates.reduce((n, d) => n + d.discount, 0)
  const discountProblem = lineStates.find((d) => d.problem)?.problem
  // Estimate shown to the cashier; pos-api computes the charged total the same way: line discounts, then the voucher
  // on what is left, then tax after every discount (Lakasir flaw 2), then cash rounding at payment.
  const voucherDiscount = voucher?.discount ?? 0
  const { afterDiscount, tax, total } = breakdown({ subtotal, lineDiscount, voucherDiscount, taxBps })
  const cashTotalRounding = cashRounding(total)
  const qtyOf = (id: string) => baseQtyInCart(cart, id)

  // Stock is only a hint here (pos-api refuses an oversold sale); an empty product says why nothing was added.
  const over = overStock(stockLines(cart))
  const itemCount = cart.reduce((n, l) => n + l.qty, 0)
  useEffect(() => {
    if (!soldOut) return
    const t = setTimeout(
      () => (setSoldOut(undefined), setSoldOutProduce(false), setSoldOutPlain(undefined)),
      soldOutPlain ? 12000 : 4000,
    )
    return () => clearTimeout(t)
  }, [soldOut, soldOutPlain])
  const sellWithoutStock = async (product: Product) => {
    setUntracking(true)
    const r = await saveProduct({ data: { id: product.id, input: { type: 'non_stock' } as unknown as ProductInput } })
    setUntracking(false)
    if (r.error) return showError(r, { action: 'mengubah produk', fallback: 'Produk belum bisa diubah.' })
    notifySuccess(`${product.name} sekarang dijual tanpa stok`)
    setSoldOut(undefined)
    setSoldOutPlain(undefined)
    await router.invalidate()
    setCart((c) => addEntry(c, { ...product, type: 'non_stock', stock: null }, null, 1))
  }
  const add = (product: Product) => {
    if (stockState(product.stock, product.lowStockThreshold) === 'out') {
      setSoldOut(soldOutMessage(product))
      setSoldOutProduce(product.madeInProduction === true && !product.deductsIngredients)
      setSoldOutPlain(
        product.type === 'product' && !product.deductsIngredients && !product.madeInProduction && !product.variantGroupId
          ? product
          : undefined,
      )
      return
    }
    setSoldOut(undefined)
    setSoldOutProduce(false)
    setSoldOutPlain(undefined)
    // UMK-2385: a menu item with choices asks for them first (they belong to the base unit).
    if (groupsFor(product).length) setChoosing({ product })
    // A product with other units asks which one first; the base unit is the default choice.
    else if (needsUnitPicker(product)) setPicking(product)
    else setCart((c) => addEntry(c, product, null, 1))
  }
  // The cart as the last scan left it: two scans in one tick must both see the first one's line.
  const cartNow = useRef(cart)
  cartNow.current = cart
  /** A code from the camera, the sheet's typed field or the search field: add the product it belongs to. */
  const scanCode = async (code: string): Promise<ScanResult> => {
    const product = await catalog.scan(code)
    if (!product) return unknownResult(code)
    if (stockState(product.stock, product.lowStockThreshold) === 'out') return soldOutResult(product.name, product.deductsIngredients, product.madeInProduction)
    // A scan adds the base unit; the unit picker is not stacked on the camera sheet.
    const next = addEntry(cartNow.current, product, null, 1)
    cartNow.current = next
    setCart(next)
    return addedResult(product.name, next.reduce((n, l) => n + l.qty, 0))
  }
  // A keyboard scanner's code (design 47: the same code twice within 1.5 s counts once).
  // L2-01: on a slow phone the tiles show long before a tap reaches React; until then they say they are loading.
  const ready = useHydrated()
  const keyDedupe = useRef(createDedupe())
  const keyboardScan = async (code: string) => {
    if (!keyDedupe.current.accept(code, Date.now())) return
    try {
      const r = await scanCode(code)
      setSoldOutProduce(false)
      if (r.kind === 'unknown') return setSoldOut(unknownTypedText(code, canQuick))
      if (r.kind === 'warn') return setSoldOut(r.detail)
      setSoldOut(undefined)
      notifySuccess(r.detail)
    } catch (e) {
      keyDedupe.current.forget(code)
      showError(e, { action: 'mencari barcode', retry: () => void keyboardScan(code) })
    }
  }
  // A keyboard scanner types the code into the search field and presses Enter. L2-02: the field is emptied at once,
  // before the lookup, so a second code scanned right after lands in an empty field instead of being wiped.
  const searchEnter = () => {
    // D7: pos-api's search also matches part of a barcode, so only a name or SKU match keeps the typed text a search.
    if (!looksLikeTypedBarcode(q, shown.filter((p) => matchesWords(p, q)).length)) return
    const code = q.trim()
    setQ('')
    void keyboardScan(code)
  }
  // L2-02: with no field focused (the cashier tapped a tile or the cart), a scanner's keys still reach the till.
  const keyboardScanRef = useRef(keyboardScan)
  keyboardScanRef.current = keyboardScan
  useEffect(() => {
    const burst = createKeyBurst()
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const el = e.target instanceof HTMLElement ? e.target : null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      // A dialog or sheet is open: its own fields and buttons own the keys.
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      const code = burst.key(e.key, e.timeStamp)
      if (code === null) return
      e.preventDefault()
      void keyboardScanRef.current(code)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const setQty = (key: string, qty: number) => setCart((c) => setEntryQty(c, key, qty))

  return (
    <main className="grid min-h-svh bg-default-secondary md:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]">
      <section aria-label="Produk" className={`min-w-0 space-y-4 p-4 ${cart.length > 0 ? 'pb-28 md:pb-4' : ''}`}>
        <QueuedSalesChip />
        <OtherDeviceBanner />
        <SaleOutboxPanel cashMethodId={methods.find((m) => m.kind === 'cash')?.id} />
        {showsSegment(resto.settings) && (
          <OrderTypeSegment types={offeredTypes(resto.settings)} order={order} onChange={setOrder} />
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button width="auto" asChild type="text" size="small" className="mr-auto">
            <Link to="/">
              <Icon name="arrow-left" size="sm" /> Dasbor
            </Link>
          </Button>
          <GuideButton />
          <div className="w-full sm:w-72" data-guide="kasir-search">
            <TextField
              aria-label="Cari produk"
              type="search"
              size="small"
              leadingAdornment={<Icon name="search" size="sm" />}
              placeholder="Ketik nama atau kode…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  searchEnter()
                }
              }}
            />
          </div>
          {canShowScan(scanSupport) && (
            <Button
              width="auto"
              type="outline"
              size="small"
              className="min-h-11"
              onClick={() => {
                primeBeep()
                setScanOpen(true)
              }}
              data-guide="kasir-scan"
            >
              <Icon name="camera" size="sm" /> Scan
            </Button>
          )}
          {canQuick && (
            <Button width="auto" type="outline" size="small" className="min-h-11" onClick={() => setQuickOpen(true)}>
              <Icon name="plus" size="sm" /> Produk cepat
            </Button>
          )}
        </div>
        {categories.length > 1 && (
          // R7-a2-02: tabs keep their width and a gap, scroll sideways, and fade at the edge while more follow.
          <ScrollCue>
            <Tabs value={category} onValueChange={setCategory} size="xsmall">
              <TabsList label="Kategori" className={SCROLL_TABS}>
                <TabsTrigger value={ALL_CATEGORIES}>Semua</TabsTrigger>
                {categories.map((c) => (
                  <TabsTrigger key={c.id} value={c.id}>
                    {c.name}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </ScrollCue>
        )}
        {soldOut && <ErrorText tone="warning">{soldOut}</ErrorText>}
        {soldOut && soldOutProduce && canQuick && (
          <Link to="/produksi" className="flex min-h-11 items-center text-sm font-semibold text-default-brand underline">
            Buka Produksi
          </Link>
        )}
        {soldOut && soldOutPlain && canQuick && (
          <ActionRow align="start">
            <Button asChild type="outline" color="light" size="small" width="auto">
              <Link to="/stok-opname">Isi stok</Link>
            </Button>
            <Button size="small" width="auto" isLoading={untracking} onClick={() => void sellWithoutStock(soldOutPlain)}>
              Jual tanpa stok
            </Button>
          </ActionRow>
        )}
        {catalog.source === 'device' && (
          <Alert variant="warning" size="small" role="status">
            {deviceCatalogNote(!offlineNow())}
          </Alert>
        )}
        {catalog.loading && (
          <div role="status" className="flex items-center gap-2 text-sm text-default-secondary">
            <Spinner /> Mencari produk…
          </div>
        )}
        {products.length === 0 && productsTotal === 0 && isBrowsingFirstPage(q, category) ? (
          <Card>
            <Empty kind="box"
              title="Belum ada produk aktif"
              hint="Tambahkan produk di Katalog untuk mulai berjualan."
              action={
                <ActionRow>
                  <Button width="auto" asChild type="outline">
                    <Link to="/catalog/products">Buka katalog</Link>
                  </Button>
                  {canQuick && (
                    <Button width="auto" onClick={() => setQuickOpen(true)}>
                      Tambah produk cepat
                    </Button>
                  )}
                </ActionRow>
              }
            />
          </Card>
        ) : catalog.failed ? (
          <Card>
            <div role="alert" className="space-y-3 p-4">
              <ErrorText>{searchFailureText(catalog.failed)}</ErrorText>
              <Button width="auto" type="outline" onClick={catalog.retry}>
                Coba lagi
              </Button>
            </div>
          </Card>
        ) : shown.length === 0 && catalog.loading ? null : shown.length === 0 ? (
          <Card>
            <Empty kind="search" size="sm"
              title="Produk tidak ditemukan"
              hint={canQuick ? 'Jual dulu: tambahkan sebagai produk cepat, lengkapi modal nanti.' : 'Coba kata atau kategori lain.'}
              action={
                canQuick && (
                  <Button width="auto" type="outline" onClick={() => setQuickOpen(true)}>
                    Tambah produk cepat
                  </Button>
                )
              }
            />
          </Card>
        ) : (
          <>
          {!ready && (
            <div role="status" className="flex items-center gap-2 text-sm text-default-secondary">
              <Spinner /> Memuat kasir… produk bisa diketuk sebentar lagi.
            </div>
          )}
          <ul
            inert={!ready}
            aria-busy={!ready || undefined}
            className={`grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5${ready ? '' : ' cursor-wait opacity-60'}`}
            data-guide="kasir-products"
          >
            {tiles.map((t) => {
              if (t.kind === 'group') return <VariantTile key={t.key} tile={t} count={t.variants.reduce((n, v) => n + qtyOf(v.id), 0)} onOpen={() => openVariantTile(t)} />
              const p = t.product
              const state = stockState(p.stock, p.lowStockThreshold)
              const label = stockLabel(p)
              // Design 66: a recipe product its ingredients cannot make is greyed and cannot be added.
              const blocked = state === 'out' && p.deductsIngredients === true
              return (
                <li key={p.id}>
                  <MenuTile
                    name={p.name}
                    price={rupiah(p.sellingPrice)}
                    priceNote={needsUnitPicker(p) ? `/ ${p.unit}` : undefined}
                    label={`Tambah ${p.name}`}
                    onClick={() => add(p)}
                    dimmed={state === 'out'}
                    blocked={blocked}
                    count={qtyOf(p.id)}
                    countBadge={(n) => <Badge>{n}</Badge>}
                    details={
                      <>
                        <span className="text-xs text-default-secondary">{p.category.name}</span>
                        <span className="text-xs text-default-secondary">
                          {label.badge ? <Badge color={label.badge}>{label.text}</Badge> : label.text}
                        </span>
                        {newPrices.has(p.id) && (
                          <span>
                            <Badge color="primary">Harga baru</Badge>
                          </span>
                        )}
                      </>
                    }
                  />
                </li>
              )
            })}
          </ul>
          <CatalogMore
            label={shownLabel(shown.length, catalog.total)}
            hasMore={catalog.hasMore}
            loading={catalog.loadingMore}
            onMore={() =>
              void catalog.loadMore().catch((e: unknown) => showError(e, { action: 'memuat produk berikutnya', retry: () => void catalog.loadMore() }))
            }
          />
          </>
        )}
      </section>

      <aside
        aria-label="Rincian pesanan"
        data-guide="kasir-cart"
        className={`flex min-w-0 flex-col gap-3 border-default-primary bg-default-primary p-4 md:sticky md:top-0 md:h-svh md:overflow-y-auto md:border-l md:[&>*]:shrink-0 ${cart.length > 0 ? 'pb-28 md:pb-4' : ''}`}
      >
        <div className="flex min-w-0 flex-col gap-1">
          <Text as="h1" variant="h5" weight="bold">
            Rincian pesanan
          </Text>
          <div className="flex flex-wrap gap-1">
            <Button width="auto" type="text" size="compact" className="min-h-11" onClick={() => setListing(true)}>
              {awaitingCount ? `Menunggu (${awaitingCount})` : 'Menunggu'}
            </Button>
            <Button width="auto" asChild type="text" size="compact" className="min-h-11">
              <Link to="/kasir/riwayat">Riwayat</Link>
            </Button>
            <Button width="auto" asChild type="text" size="compact" className="min-h-11">
              <Link to="/kasir/kas-laci">Kas laci</Link>
            </Button>
            {/* UMK-2124: the owner hands the till to a helper behind the owner PIN. */}
            {owner && <HandoverButton />}
            {/* UMK-2172: a cashier hands the till over without closing the shift, or signs out. */}
            {cashier && <LeaveTillButton leave="kasir" hasCart={cart.length > 0} onHold={holdThisCart} />}
            <Button width="auto" asChild type="text" size="compact" color="danger" className="min-h-11">
              <Link to="/kasir/tutup">{solo ? 'Tutup hari' : 'Tutup kasir'}</Link>
            </Button>
            {cashier && <LeaveTillButton leave="keluar" hasCart={cart.length > 0} onHold={holdThisCart} />}
          </div>
          <SinceNotices ownIds={pend.state.sales.map((t) => t.id)} />
          <AdminPinReminder />
          <UnpricedReminder />
        </div>
        {solo && <CloseYesterday shift={shift} />}
        <OpeningCard shift={shift} />
        {!pend.durable && (
          <Alert variant="warning" size="small" role="alert">
            {NOT_STORED_TEXT}
          </Alert>
        )}
        {unloaded.lines.length > 0 && (
          <Alert variant="warning" size="small" role="status">
            <div className="space-y-2">
              <p>{unloadedText(unloaded.lines.length)}</p>
              <Button width="auto" type="outline" size="small" className="min-h-11" isLoading={reloading} onClick={() => void reloadUnloaded()}>
                Muat ulang
              </Button>
            </div>
          </Alert>
        )}
        {order.type && (
          <OrderDetails order={order} label={needsApp(order) ? 'Ojol' : orderText(order)} onChange={setOrder} onChangeApp={() => setAskingApp(true)} />
        )}
        <OjolAppSheet
          open={askingApp}
          current={order.app}
          onClose={() => setAskingApp(false)}
          onPick={(app) => {
            setAskingApp(false)
            setOrder({ ...order, type: 'ojol', app })
          }}
        />
        <div className="flex items-center justify-between">
          <Text as="h2" variant="h6" weight="bold">
            Pesanan
          </Text>
          {(cart.length > 0 || note || unloaded.lines.length > 0) && (
            <Button
              width="auto"
              type="text"
              size="compact"
              color="danger"
              className="min-h-11"
              onClick={() => {
                clearOrder()
                // The order is given up, not the sales made from it: those stay remembered until pos-api ends them.
                pend.dispatch({ type: 'order_cleared' })
              }}
            >
              Hapus semua
            </Button>
          )}
        </div>
        <div className="min-h-24 flex-1 overflow-y-auto md:min-h-44">
          {cart.length === 0 ? (
            <div className="flex h-full items-center justify-center rounded-2xl border border-default-primary">
              <StateView kind="cart" size="sm" title="Keranjang masih kosong">
                Ketuk produk untuk mulai.
              </StateView>
            </div>
          ) : (
            <ul className="space-y-2">
              {cart.map((l, i) => {
                const key = entryKey(l)
                const name = l.unit ? `${l.product.name} (${l.unit})` : l.product.name
                const pl = priced[i]
                const note = savingsNote(pl)
                const d = discounts[key]
                const ds = lineStates[i]
                const base = baseEquivalent(l.product, l.unit, l.qty)
                const qtyText = `${l.qty} ${unitLabel(l.product, l.unit)}${base ? ` (${base})` : ''} × ${rupiah(pl.unitPrice)}`
                return (
                  <li key={key} className="rounded-2xl border border-default-primary p-3">
                    <p className="flex justify-between gap-2">
                      <span className="min-w-0 truncate font-medium">{l.product.name}</span>
                      {ds.discount > 0 ? (
                        <span className="flex shrink-0 flex-col items-end leading-tight">
                          <s className="text-xs text-default-secondary">{rupiah(pl.lineTotal)}</s>
                          <span className="text-default-brand">{rupiah(ds.netTotal)}</span>
                        </span>
                      ) : (
                        <span className="shrink-0 text-default-brand">{rupiah(pl.lineTotal)}</span>
                      )}
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-default-secondary">
                      <span>
                        {qtyText}
                        {d && ds.discount > 0 && ` · ${discountLabel(d)}`}
                      </span>
                      {pl.appliedTier && (
                        <Badge color="success">
                          Harga grosir
                        </Badge>
                      )}
                      {d && ds.discount > 0 && (
                        <Badge color="warning">
                          {d.kind === 'price' ? 'Harga manual' : 'Diskon'}
                        </Badge>
                      )}
                    </p>
                    {l.options?.length ? <p className="mt-1 text-xs text-default-secondary">{optionsLine(l.options)}</p> : null}
                    {l.note && <p className="mt-1 text-xs text-default-secondary">{noteLine(l.note)}</p>}
                    {note && <p className="mt-1 text-xs text-default-secondary">{note}</p>}
                    {ds.problem && (
                      <p role="alert" className="mt-1 text-xs text-default-error">
                        {ds.problem}
                      </p>
                    )}
                    <div className="mt-2 flex items-center gap-2">
                      <QtyStepper name={name} qty={l.qty} onChange={(n) => setQty(key, n)} />
                      {(feats.notes || (l.unit === null && groupsFor(l.product).length > 0)) && (
                        <Button
                          width="auto"
                          type="text"
                          size="compact"
                          className="min-h-11"
                          aria-label={`Ubah pilihan atau catatan ${name}`}
                          onClick={() => setChoosing({ product: l.product, key, options: l.options, note: l.note })}
                        >
                          {groupsFor(l.product).length && l.unit === null ? 'Ubah pilihan' : 'Catatan'}
                        </Button>
                      )}
                      {canDiscount && (
                        <Button
                          width="auto"
                          type="text"
                          size="compact"
                          className="ml-auto min-h-11"
                          aria-label={`${d ? 'Ubah diskon' : 'Beri diskon'} ${name}`}
                          onClick={() =>
                            setDiscounting({
                              key,
                              productId: l.product.id,
                              name: l.product.name,
                              qtyText,
                              qty: l.qty,
                              unitPrice: pl.unitPrice,
                              lineTotal: pl.lineTotal,
                              current: d,
                            })
                          }
                        >
                          {d ? 'Ubah diskon' : 'Beri diskon'}
                        </Button>
                      )}
                    </div>
                  </li>
                )
              })}
              {!canDiscount && (
                <li className="flex flex-wrap items-center justify-between gap-x-3 px-1 text-xs text-default-secondary">
                  <span>Anda belum punya izin memberi diskon.</span>
                  {cashier && <LeaveTillButton leave="persetujuan" hasCart={cart.length > 0} onHold={holdThisCart} />}
                </li>
              )}
              {hints.map((h) => (
                <li key={`hint-${h.productId}`}>
                  <Alert variant="info" size="small">
                    {h.text}
                  </Alert>
                </li>
              ))}
            </ul>
          )}
        </div>

        <dl className="space-y-2 rounded-2xl border border-default-primary p-3 text-sm">
          <MemberRow member={member} onChange={setMember} />
          <div className="flex items-start justify-between gap-3">
            <dt className="text-default-secondary">Catatan</dt>
            <dd className="min-w-0 text-right">
              <button
                type="button"
                onClick={() => setEditingNote(true)}
                className="min-h-11 max-w-48 truncate text-default-brand hover:underline"
              >
                {note || 'Tambah catatan'}
              </button>
            </dd>
          </div>
          <VoucherRow voucher={voucher} amount={subtotal - lineDiscount} onChange={setVoucher} />
          <HoldRow hasCart={cart.length > 0} disabled={paying} onHold={async () => void (await holdThisCart())} onOpen={openHold} />
          <CatalogOrdersRow hasCart={cart.length > 0} startOpen={openOrders === true} onOpen={openHold} />
        </dl>

        <dl className="space-y-2 rounded-2xl border border-default-primary p-3 text-sm" data-guide="kasir-total">
          <Row
            label={quoteState === 'loading' ? 'Subtotal (menghitung…)' : 'Subtotal'}
            value={<span className="text-default-brand">{rupiah(subtotal)}</span>}
          />
          {lineDiscount > 0 && (
            <Row label="Diskon baris" value={<span className="text-default-brand">{rupiah(-lineDiscount)}</span>} />
          )}
          {voucher && (
            <Row
              label={`Diskon voucher ${voucher.code}`}
              value={<span className="text-default-brand">{rupiah(-voucherDiscount)}</span>}
            />
          )}
          {(lineDiscount > 0 || voucher) && (
            <Row label="Setelah diskon" value={<span className="text-default-brand">{rupiah(afterDiscount)}</span>} />
          )}
          <Row label={`Pajak ${taxBps / 100}%`} value={<span className="text-default-brand">{rupiah(tax)}</span>} />
          {cashTotalRounding > 0 && (
            <Row label="Pembulatan tunai" value={<span className="text-default-brand">{rupiah(cashTotalRounding)}</span>} />
          )}
          <div className="flex justify-between border-t border-default-primary pt-2 text-base font-bold">
            <dt>{cashTotalRounding > 0 ? 'Total tunai' : 'Total'}</dt>
            <dd className="text-default-brand">{rupiah(total + cashTotalRounding)}</dd>
          </div>
          {cashTotalRounding > 0 && (
            <p className="text-xs text-default-secondary">Non-tunai {rupiah(total)}, tanpa pembulatan.</p>
          )}
        </dl>
        {quoteState === 'offline' && (
          <Alert variant="info" size="small" role="status">
            Tidak ada sinyal. Total ini dari harga di HP; pos-api menghitung ulang saat penjualan terkirim. Penjualan tunai,
            debit, dan kasbon tetap bisa disimpan di HP.
          </Alert>
        )}
        {quoteState === 'error' && (
          <Alert
            variant="warning"
            size="small"
            role="alert"
            action={
              <Button type="outline" color="light" size="small" width="auto" onClick={() => setQuoteTry((n) => n + 1)}>
                Coba lagi
              </Button>
            }
          >
            Harga satuan dan grosir belum bisa dicek ke server, jadi total ini hanya perkiraan dan bisa lebih tinggi
            dari yang ditagihkan. Coba lagi sebelum lanjut ke pembayaran.
          </Alert>
        )}
        {over.length > 0 && (
          <Alert variant="warning" size="small" role="alert">
            {overStockMessage(over[0])}
          </Alert>
        )}
        {discountProblem && (
          <Alert variant="warning" size="small" role="alert">
            {discountProblem}
          </Alert>
        )}
        <Button
          size="large"
          width="full"
          className="md:sticky md:bottom-0"
          disabled={
            !canProceedToPayment({
              cartSize: cart.length,
              overCount: over.length,
              quoteState,
            }) || !!discountProblem
          }
          onClick={startPay}
          data-guide="kasir-pay"
        >
          Lanjut ke pembayaran
        </Button>
      </aside>

      {/* UMK-2150: on a phone the cart sits below the product grid, so the total and the pay button stay in reach. */}
      {cart.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
          <CartBar
            items={`${itemCount} item`}
            itemsLabel={`Lihat pesanan, ${itemCount} item`}
            onItems={() => document.querySelector('[data-guide="kasir-cart"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            pay={`Bayar ${rupiah(total + cashTotalRounding)}`}
            onPay={startPay}
            payDisabled={!canProceedToPayment({ cartSize: cart.length, overCount: over.length, quoteState }) || !!discountProblem}
          />
        </div>
      )}

      <VariantPicker
        groupId={variantTile?.groupId}
        name={variantTile?.name ?? ''}
        products={variantRows}
        onClose={() => setVariantTile(undefined)}
        onPick={(product) => {
          setVariantTile(undefined)
          add(product)
        }}
      />
      <OptionsSheet
        product={choosing?.product}
        groups={choosing ? groupsForLine(choosing) : []}
        notes={feats.notes}
        editing={choosing?.key ? { options: choosing.options, note: choosing.note } : undefined}
        onClose={() => setChoosing(undefined)}
        onDone={(product, extras) => {
          const at = choosing?.key
          if (at) {
            const moved = cart.find((l) => entryKey(l) === at)
            setCart((c) => setEntryExtras(c, at, extras))
            // A discount stays with its line when the line's choices change.
            if (moved && discounts[at]) {
              const next = entryKey({ ...moved, ...extras, note: extras.note || undefined })
              setDiscounts((d) => {
                const { [at]: kept, ...rest } = d
                return next in rest ? rest : { ...rest, [next]: kept }
              })
            }
            notifySuccess('Pilihan dan catatan diubah')
          } else setCart((c) => addEntry(c, product, null, 1, extras))
          setChoosing(undefined)
        }}
      />
      <UnitPicker
        product={picking}
        onClose={() => setPicking(undefined)}
        onAdd={(product, unit, qty) => {
          setCart((c) => addEntry(c, product, unit, qty))
          setPicking(undefined)
        }}
      />
      <BarcodeScanSheet
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onCode={(code) => scanCode(code)}
        status={`Di keranjang ${cart.reduce((n, l) => n + l.qty, 0)} barang`}
        onAddUnknown={
          canQuick
            ? (code) => {
                setScanOpen(false)
                setQuickBarcode(code)
                setQuickOpen(true)
              }
            : undefined
        }
      />
      <QuickProductDialog
        open={quickOpen}
        initialName={quickBarcode ? '' : q.trim()}
        barcode={quickBarcode}
        onClose={() => {
          setQuickOpen(false)
          setQuickBarcode(undefined)
        }}
        onCreated={(product) => {
          catalog.remember([product])
          setQuickOpen(false)
          setQuickBarcode(undefined)
          setQ('')
          setCart((c) => addEntry(c, product, null, 1))
          void router.invalidate() // the grid lists it from now on
        }}
      />
      <NoteDialog open={editingNote} note={note} onClose={() => setEditingNote(false)} onSave={setNote} />
      <DiscountDialog
        target={discounting}
        pinRequired={pinRequired}
        onClose={() => setDiscounting(undefined)}
        onApply={(key, d) => setDiscounts((all) => ({ ...all, [key]: d }))}
        onRemove={(key) =>
          setDiscounts((all) => {
            const { [key]: _gone, ...rest } = all
            return rest
          })
        }
      />
      {paying && (
        <PayDialog
          order={orderFields(order)}
          ojolApp={isOjol(order) ? appLabel(order.app) : undefined}
          subtotal={subtotal}
          lineDiscount={lineDiscount}
          afterDiscount={afterDiscount}
          discounts={discounts}
          lineAmounts={priced.map((pl, i) => {
            const d = discounts[entryKey(cart[i])]
            return {
              gross: pl.lineTotal,
              net: lineStates[i].netTotal,
              label: d && lineStates[i].discount > 0 ? discountLabel(d) : undefined,
            }
          })}
          onApprovalLost={(i) => {
            // pos-api no longer takes the line's PIN approval (expired, used): the line asks for the PIN again.
            const key = entryKey(cart[i])
            setDiscounts((all) => (all[key] ? { ...all, [key]: { kind: all[key].kind, value: all[key].value } } : all))
            setPaying(false)
          }}
          taxBps={taxBps}
          tax={tax}
          total={total}
          cart={cart}
          note={note}
          pend={pend}
          methods={methods}
          chargeable={onlineBlocked(pend.state) ? [] : chargeable}
          onlineUnavailable={onlineUnavailable}
          banks={banks}
          onlineBlocked={onlineBlocked(pend.state)}
          buyerSourceEnabled={buyerSourceEnabled}
          buyerSource={buyerSource}
          onBuyerSourceChange={setBuyerSource}
          qris={qris}
          member={member}
          onMemberChange={setMember}
          voucher={voucher}
          onClose={() => setPaying(false)}
          onClearOrder={clearOrder}
          onAwaiting={(payment, ev) => {
            setPaying(false)
            track(payment, ev)
          }}
        />
      )}
      <SuccessDialog sale={paid} kitchen={tillFeatures(resto).kitchen} onClose={() => setPaid(undefined)} />
      <AwaitingList
        durable={pend.durable}
        open={listing}
        onClose={() => setListing(false)}
        onPick={(payment) => track(payment, { type: 'sale_picked', saleId: payment.saleId })}
      />
      <ResumeGate gate={gateOf(pend.state)} onRetry={checks.retry} onAside={() => pend.dispatch({ type: 'set_aside' })} />
      {online && (
        <OnlineWait
          key={online.payment.saleId}
          initial={online.payment}
          own={online.own}
          onCompleted={(saleId) => {
            // F3-03: the paid order leaves the cart behind the result sheet at once (only this cart's own order).
            if (finishPlan(pend.current(), saleId, { kind: 'paid' }).clearCart) clearOrder()
          }}
          onFinish={(r: OnlineFinish) => {
            // What the end means for the cart depends on whose sale it was, read before the sale is forgotten (a
            // picked sale, or one the order moved on from, never touches this cart). Only this sale is forgotten.
            const plan = finishPlan(
              pend.current(),
              r.saleId,
              r.kind === 'paid' || r.kind === 'parked' ? { kind: 'paid' } : { kind: 'closed', again: r.again },
            )
            pend.dispatch({ type: 'sale_finished', saleId: r.saleId })
            const { [r.saleId]: _done, ...rest } = known.current
            known.current = rest
            setPayments(rest)
            void router.invalidate() // stock is back (or sold): fresh products for the next order
            if (plan.clearCart) {
              clearOrder()
              setPaying(false)
            }
            // Expired or failed: straight to choosing another way to pay, the cart is still there.
            if (plan.openPay) setPaying(true)
          }}
        />
      )}
    </main>
  )
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-default-secondary">{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

function NoteDialog({
  open,
  note,
  onClose,
  onSave,
}: {
  open: boolean
  note: string
  onClose: () => void
  onSave: (n: string) => void
}) {
  const [text, setText] = useState(note)
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => (o ? setText(note) : onClose())}
      centered
      size="small"
      title="Catatan pesanan"
    >
      <form
        className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-6"
        onSubmit={(e) => {
          e.preventDefault()
          onSave(text.trim())
          onClose()
        }}
      >
        <TextField
          label="Catatan"
          autoFocus
          multiline
          rows={3}
          maxLength={200}
          showCounter
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <ActionRow>
          <Button width="auto" type="outline" color="light" onClick={onClose}>
            Batal
          </Button>
          <Button width="auto" htmlType="submit">
            Simpan
          </Button>
        </ActionRow>
      </form>
    </Dialog>
  )
}

// Lakasir's payment numpad: 7-8-9 on top, 000 for round notes, backspace.
// g68c-01: four keys a row, so the keypad is three rows and stays above Tutup/Bayar on a phone and a 768 px laptop.
const NUMPAD = ['7', '8', '9', 'hapus', '4', '5', '6', '000', '1', '2', '3', '0'] as const
const PAID_NOT_RUPIAH = 'Harus bilangan bulat rupiah, misalnya 50.000'
const PAID_SHORT = 'Uang dibayar kurang dari jumlah yang harus dibayar'
const AMOUNT_ERRORS: ReadonlySet<string> = new Set([PAID_NOT_RUPIAH, PAID_SHORT])

const BLOCKED_TEXT = { recorded: RECORDED_TEXT, request_out: REQUEST_OUT_TEXT, own_sale_open: OWN_SALE_OPEN_TEXT }

function PayDialog({
  subtotal,
  lineDiscount,
  afterDiscount,
  discounts,
  lineAmounts,
  onApprovalLost,
  taxBps,
  tax,
  total,
  cart,
  note,
  pend,
  methods: allMethods,
  chargeable,
  onlineUnavailable,
  banks,
  qris,
  member,
  onMemberChange,
  voucher,
  onClose,
  onClearOrder,
  onAwaiting,
  onlineBlocked,
  buyerSourceEnabled,
  buyerSource,
  onBuyerSourceChange: setBuyerSource,
  order,
  ojolApp,
}: {
  subtotal: number
  /** UMK-1990: the cart's line discounts, and the amount after them and the voucher (tax comes after both). */
  lineDiscount: number
  afterDiscount: number
  discounts: Record<string, LineDiscount>
  /** Each cart line at the server's price (`gross`) and after its discount (`net`), with the discount's label. */
  lineAmounts: { gross: number; net: number; label?: string }[]
  /** The sale was refused because line `index` lost its PIN approval. */
  onApprovalLost: (index: number) => void
  taxBps: number
  tax: number
  total: number
  cart: CartLine[]
  note: string
  /** The register's memory of unfinished sales: the key of each request is read from it when the request is sent. */
  pend: PendingHandle
  methods: PaymentMethod[]
  chargeable: string[]
  onlineUnavailable: boolean
  banks: Record<string, Bank[]>
  qris: Qris
  member: MemberOption | null
  onMemberChange: (m: MemberOption | null) => void
  voucher: AppliedVoucher | null
  onClose: () => void
  /** Empties the cart and its member, voucher and discount (the order is over). */
  onClearOrder: () => void
  /** UMK-1991: the sale was written and now waits for its QRIS or VA payment (`ev` is that fact for the memory). */
  onAwaiting: (payment: SalePayment, ev: PendingEvent) => void
  /** A sale remembered before a reload is still unchecked: online methods wait (cash is never blocked). */
  onlineBlocked: boolean
  /** V3-08: show the folded "Pembeli tahu dari" row. */
  buyerSourceEnabled: boolean
  /** The order's buyer source, kept by the register (g68-02). */
  buyerSource: BuyerSource | null
  onBuyerSourceChange: (s: BuyerSource | null) => void
  /** UMK-2385 design 76: the order type, table and ojol code, sent with the sale. */
  order: OrderFields
  /** An ojol order ("GoFood"): paid through the app, no method of the till's, no cash (design 76, screen 3b). */
  ojolApp?: string
}) {
  const lost = useLost()
  const router = useRouter()
  const navigate = useNavigate()
  // UMK-2162: "Ke Pembelian" on a short recipe ingredient is for the owner only (design 66).
  const owner = useIsOwner()
  const { offered: methods, hidden: hiddenOnline } = useMemo(
    () => offeredMethods(allMethods, chargeable, qris.configured),
    [allMethods, chargeable, qris.configured],
  )
  const hiddenNote = hiddenOnlineNote(hiddenOnline, onlineUnavailable)
  const [paidText, setPaidText] = useState('')
  const [methodId, setMethodId] = useState(() => methods.find((m) => m.kind === 'cash')?.id ?? methods[0]?.id ?? '')
  const method = ojolApp ? undefined : methods.find((m) => m.id === methodId)
  // UMK-2037: a virtual account is made for one bank, chosen before it is created; a method without banks needs none.
  // A held VA sale (written, its charge unanswered) is repeated with the same bank: it is chosen again for the cashier.
  const [bankCode, setBankCode] = useState(() => heldBank(pend.state, methodId))
  const bankList = useMemo(() => (method?.kind === 'online' ? banksFor(banks, method.gatewayMethod) : []), [banks, method])
  // Kasbon: paid may be 0 and the rest becomes the member's receivable; debit/wallet: exactly the total.
  const isCredit = method?.kind === 'credit'
  const step = payStepOf(method?.kind)
  const isExact = step === 'confirm' || step === 'online'
  const [error, setError] = useState<string>()
  // A refusal about the amount sits under its field; any other one is below the keypad, which the sheet's fixed
  // Tutup/Bayar row covers on a 360x640 phone, so it is scrolled into view (design 51 walk, 30 Nov).
  const amountError = error !== undefined && AMOUNT_ERRORS.has(error) ? error : undefined
  const errorRef = useRef<HTMLDivElement>(null)
  const amountBox = useRef<HTMLDivElement>(null)
  const manyMethods = methods.length > 4
  const pointerPick = useRef(false)
  // g68g-03: `preventScroll`, because the field sits in the sticky block at the end of the sheet: a plain focus scrolls
  // the sheet to its end and leaves the subtotal and the tax under the header until a swipe.
  const typeAmount = () => setTimeout(() => amountBox.current?.querySelector('input')?.focus({ preventScroll: true }), 0)
  const pickMethod = (v: string) => {
    // g68d-04: cash handed over is not a down payment (nor the other way round): moving between Kasbon and
    // another method empties the amount.
    if ((methods.find((m) => m.id === v)?.kind === 'credit') !== isCredit) setPaidText('')
    setMethodId(v)
    setBankCode(heldBank(pend.state, v))
    setError(undefined)
    // g68f-03: a method picked by mouse hands the keyboard back to the amount, so typed digits and Enter pay. Arrow
    // keys inside the method row keep their focus there.
    if (pointerPick.current) {
      pointerPick.current = false
      typeAmount()
    }
  }
  // g68f-03: with a mouse and keyboard (or a scanner) the sheet opens on the amount, whatever the dialog focused first.
  // A touch screen keeps its on-screen keypad and gets no system keyboard pushed up.
  // On a touch screen it opens on the amount for cash as before (it was `autoFocus`), never for a kasbon.
  useEffect(() => {
    if (!isCredit || window.matchMedia?.('(pointer: fine)').matches) typeAmount()
  }, [])
  useEffect(() => {
    if (error && !amountError) errorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [error, amountError])
  // Typing, a chip or the keypad answers the amount refusal, so it goes as the amount changes.
  useEffect(() => setError((e) => (e !== undefined && AMOUNT_ERRORS.has(e) ? undefined : e)), [paidText])
  const [busy, setBusy] = useState(false)
  // UMK-2133: the request that got no answer, kept so it can be saved on this device instead.
  const [unsent, setUnsent] = useState<SaleInput>()
  const actorId = useActorId()
  function keepWithoutSignal(input: SaleInput | undefined = unsent, needsPin?: CreditLimitRefusal) {
    if (!input) return
    const label = isCredit && member ? `${method?.name ?? 'Kasbon'} · ${member.name}` : (method?.name ?? 'Tunai')
    const local = nextLocalNumber(deviceStore())
    const lines = cart.map((l) => ({ name: l.product.name, qty: l.qty }))
    // r8-05: what the customer handed over and the change, for the temporary receipt.
    const handed = !isCredit && input.paid > 0 ? { received: input.paid, change: Math.max(input.paid - payable, 0) } : {}
    const record = queuedSale(input, actorId, label, due, { localNumber: local, lines, ...handed })
    // r8-04: a kasbon past the limit waits for the owner's PIN in the queue, so it never arrives refused first.
    const kept = needsPin
      ? { ...record, error: PIN_LATER_TEXT, refusal: { code: 'credit_limit_exceeded', ...needsPin } }
      : record
    if (!saleOutbox.add(deviceStore(), kept)) {
      return setError('HP ini tidak bisa menyimpan penjualan. Tunggu sinyal kembali, lalu coba lagi.')
    }
    pend.dispatch({ type: 'recorded_acked' })
    writeCart({ lines: [], note: '' })
    onClearOrder()
    setUnsent(undefined)
    window.dispatchEvent(new Event(SALE_OUTBOX_CHANGED))
    setError(undefined)
    notifySuccess('Penjualan disimpan di HP. Dikirim otomatis begitu sinyal kembali.')
    onClose()
  }
  // UMK-1992: the wallet method shows the store's static QRIS image (or says it is not set).
  const [qrisBroken, setQrisBroken] = useState(false)
  const lock = useRef(false) // state lags a burst of clicks; the ref does not
  // The server computes the total; when it disagrees with this screen (a price changed), its figure is shown and due.
  const [serverTotal, setServerTotal] = useState<number>()
  const due = serverTotal ?? total
  // Cash only: the server rounds the amount due up to the next Rp100 (UMK-1993); other methods pay the exact total.
  const isCash = method?.kind === 'cash'
  const rounding = isCash ? cashRounding(due) : 0
  const payable = due + rounding
  const plainTotal = tax === 0 && lineDiscount === 0 && !voucher && rounding === 0
  // g68g-03: what the total is made of, on the total line itself, so it is on screen whatever scrolls behind.
  const cut = lineDiscount + (voucher?.discount ?? 0)
  const totalParts = totalBreakdown(subtotal, cut, tax, taxBps, rupiah)
  const totalPartsShort = totalBreakdown(subtotal, cut, tax, taxBps, rupiah, true)
  const paid = parseRupiah(paidText)
  const change = Number.isNaN(paid) ? null : paid - payable
  // "Terbaca: Rp20.000" as MoneyPreview says it (feature 50), on the change line for a cash sale (g68c-01).
  const readPaid = (() => {
    const r = readMoney(paidText)
    return r.ok && r.value > 0 ? r.value : 0
  })()
  // Design 60 (UMK-2166/2167): the picked customer's debt, the due days the cashier may change for this sale, and the
  // "Melewati batas utang" screen with the owner's PIN.
  const [credit, setCredit] = useState<CreditState>({ state: 'idle' })
  const [dueDaysText, setDueDaysText] = useState<string | null>(null)
  // a3-03: the approval code printed by the EDC machine, optional.
  const [edcCode, setEdcCode] = useState('')
  const [limit, setLimit] = useState<CreditLimitRefusal>()
  const [limitPinError, setLimitPinError] = useState<string>()
  const creditOf = (id: string) => {
    setCredit({ state: 'loading' })
    loadMemberCredit({ data: id }).then(
      (c) => {
        keepCredit(scopedStore(deviceStore(), actorId), id, c)
        setCredit({ state: 'ready', credit: c })
      },
      (e: unknown) => {
        lost(e)
        // co-02: no signal: the last balance this device saw stands in, and the limit is checked against it.
        const kept = keptCredit(scopedStore(deviceStore(), actorId), id)
        if (!kept) return setCredit({ state: 'error' })
        const { at, ...credit } = kept
        setCredit({ state: 'ready', credit, cached: true, asOf: at ?? undefined })
      },
    )
  }
  const memberId = member?.id
  useEffect(() => {
    setDueDaysText(null)
    if (isCredit && memberId) creditOf(memberId)
    else setCredit({ state: 'idle' })
    // creditOf only sets state; the customer and the method decide when it is read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCredit, memberId])
  const defaultDueDays = credit.state === 'ready' ? credit.credit.defaultDueDays : 14
  const dueDays = dueDaysText === null ? defaultDueDays : Number(dueDaysText)

  async function pay(amount: number, ownerPin?: string, limitAskedLater = false) {
    if (lock.current) return
    const pinLater = limitAskedLater ? limit : undefined
    if (limitAskedLater) setLimit(undefined)
    if (isCredit) {
      if (!member) return setError('Pilih pelanggan untuk kasbon.')
      if (!paidText.trim()) amount = 0 // no down payment
      const problem = downPaymentProblem(due, amount)
      if (problem) return setError(downPaymentText(problem, due, rupiah))
      if (dueDaysText !== null && dueDaysError(dueDaysText)) return setError(dueDaysError(dueDaysText))
      // co-02: a balance from this device's memory: the limit is checked here, with the kasbon already queued. A
      // sale the owner approves later is queued without a PIN and asked for it when it is sent.
      if (credit.state === 'ready' && credit.cached && !ownerPin && !limitAskedLater) {
        const queued = queuedKasbonOf(saleOutbox.read(deviceStore(), actorId), member.id)
        const over = localLimitRefusal(credit.credit, queued, newKasbon(due, amount))
        if (over) {
          setLimitPinError(undefined)
          return setLimit(over)
        }
      }
    } else if (isExact || ojolApp) {
      amount = due
    } else if (!paidText.trim()) amount = payable // "Bayar uang pas": the button said so (design 51)
    else if (Number.isNaN(amount)) return setError(PAID_NOT_RUPIAH)
    else if (amount < payable) return setError(PAID_SHORT)
    if (method?.kind === 'debit' && edcCodeError(edcCode)) return setError(edcCodeError(edcCode))
    // The key is read from the register's memory NOW, never from this render: the error dialog's "Coba lagi" runs an
    // older closure of this function, and must still send the key of the sale that was last written.
    const online = step === 'online'
    const bank = online ? bankToSend(bankList, bankCode) : null
    const missing = online ? bankError(bankList, bankCode) : undefined
    if (missing) return setError(missing)
    const sentMethod = ojolApp ? '' : methodId
    const plan = pend.send(sentMethod, bank)
    if ('blocked' in plan) return setError(BLOCKED_TEXT[plan.blocked])
    const sendKey = plan.key
    lock.current = true
    setBusy(true)
    setError(undefined)
    const fields: Omit<SaleInput, 'key'> = {
      lines: requestLines(cart).map((l, i) => ({ ...l, ...discountFields(discounts[entryKey(cart[i])], true) })),
      paid: amount,
      note: note || undefined,
      memberId: member?.id,
      voucherCode: voucher?.code,
      paymentMethodId: sentMethod || undefined,
      bank: bank ?? undefined,
      ...order,
      dueDays: isCredit && dueDaysText !== null ? dueDays : undefined,
      edcApprovalCode: edcCodeToSend(method?.kind, edcCode),
      ownerPin,
      buyerSource: sourceToSend(buyerSourceEnabled, buyerSource),
    }
    setUnsent(undefined)
    const res = await createSale({ data: { key: sendKey, ...fields } }).catch((e: unknown) => {
      lost(e) // a sign-in redirect is followed; any other failure is "no answer"
      return {
      ok: false as const,
      error: NO_ANSWER_TEXT,
      total: undefined,
      errors: undefined,
      status: 0,
      code: undefined,
      saleId: undefined,
      creditLimit: undefined,
      }
    })
    lock.current = false
    setBusy(false)
    const paymentOf = res.ok && res.data.status === 'awaiting_payment' ? parsePayment(res.data.payment) : null
    const answer: SaleAnswer = res.ok
      ? res.data.status === 'awaiting_payment'
        ? { ok: true, awaiting: true, saleId: res.data.id, readable: paymentOf !== null }
        : { ok: true, awaiting: false }
      : { ok: false, status: res.status ?? 0, saleId: res.saleId, error: res.error }
    // What the answer means for the key and the remembered sales is decided in `-pending.ts` (a cancelled sale's key
    // is spent, a sale written but not charged is kept, another body under a used key means a sale already exists).
    const ev = saleAnswerEvent(pend.current(), { key: sendKey, methodId: sentMethod, online, bank }, answer)
    if (!res.ok) {
      pend.dispatch(ev)
      // UMK-2133: no answer at all for a cash, debit or kasbon sale: it can wait on this device (same key).
      if (res.status === 0 && canQueueSale(method?.kind)) {
        // co-04: the offer below says it all; no error dialog and no "data belum tersimpan" above it.
        // r8-04: the cashier already chose "PIN saat terkirim": keep it now, no second button to find.
        if (pinLater) return keepWithoutSignal({ key: sendKey, ...fields }, pinLater)
        setUnsent({ key: sendKey, ...fields })
        return setError(undefined)
      }
      // co-05: a QR, VA or payment link needs the signal to show the customer a code: say so and offer cash.
      if (res.status === 0 && online) return setError(ONLINE_NEEDS_SIGNAL)
      // UMK-2385: an ojol order does not wait on the device (pos-api prices it with the ojol price when it arrives,
      // so a temporary receipt could show the wrong total): the order stays in the cart until the signal is back.
      if (res.status === 0 && ojolApp) return setError(OJOL_NEEDS_SIGNAL)
      // UMK-2167: past the customer's limit the sheet turns into "Melewati batas utang" (its own screen, no dialog);
      // a wrong or locked owner PIN is said on that screen's PIN field.
      if (res.status === 409 && res.creditLimit) {
        setLimitPinError(undefined)
        return setLimit(res.creditLimit)
      }
      if (ownerPin && (res.status === 422 || res.status === 429) && (res.errors?.pin || res.code)) {
        setLimitPinError(res.errors?.pin ?? res.error)
        return
      }
      if (ev.type === 'sale_mismatch') {
        // The first sale exists (or may): never a silent dead end. The dialog and the notice above the button say so.
        showError(res, { action: 'menyimpan penjualan' }, () => recordedDescription(res.error))
        return setError(RECORDED_TEXT)
      }
      // UMK-2121: a till opened while the owner ran the store alone skips the PIN; if staff was added since, pos-api
      // asks for one. Read `discountPinRequired` again so the lines ask for the PIN before the next try.
      if (res.status === 422 && res.code === 'DISCOUNT_APPROVAL_REQUIRED') void router.invalidate()
      // UMK-1990: a line's PIN approval ran out or was used: that line asks for the PIN again before the next try.
      const lostApproval = Object.keys(res.errors ?? {})
        .map((k) => /^lines\.(\d+)\.discountApprovalId$/.exec(k)?.[1])
        .find((n) => n !== undefined)
      if (res.status === 422 && lostApproval !== undefined) {
        showError(res, { action: 'menyimpan penjualan' })
        return onApprovalLost(Number(lostApproval))
      }
      // pos-api's 422 on `bank` (UMK-2037): the bank list moved on, the sale (if one was written) is cancelled.
      if (res.status === 422 && res.errors?.bank) {
        setBankCode('')
        const text = bankRefusalText(res.code)
        showError({ status: 422, error: text, todo: 'Pilih bank atau metodenya lagi, lalu coba lagi.' }, { action: 'membuat nomor VA' })
        void router.invalidate() // the banks are read again
        return setError(text)
      }
      // UMK-2162 (design 66): a recipe ingredient ran short. The cart stays; the owner can go buy stock.
      if (res.status === 422 && res.code === 'INGREDIENT_SHORT') {
        showError(
          res,
          { action: 'menyimpan penjualan', title: INGREDIENT_SHORT_TITLE, retry: owner ? () => void navigate({ to: '/pembelian' }) : undefined, retryLabel: 'Ke Pembelian' },
          () => ingredientShortDescription(res.error, res.ingredient, owner),
        )
        return setError(res.error)
      }
      showError(
        res.status === 503 || (res.status === 409 && res.code)
          ? { ...saleFailure(res.status, res.code, res.saleId, online), error: res.error }
          : res,
        {
          action: 'menyimpan penjualan',
          // A sale that waits for its payment is repeated with the same key: it is never a second sale.
          retry: res.status === 503 ? () => void pay(amount) : undefined,
        },
      )
      if (res.total !== undefined && res.total !== due) {
        setServerTotal(res.total)
        void router.invalidate() // the grid shows the new prices too
        return setError(`Harga berubah: total terbaru ${rupiah(res.total)}. Periksa lalu bayar lagi.`)
      }
      // A sale written but never charged still holds its stock: say why a last unit is refused.
      const stockHeld = res.status === 409 && !res.saleId && holdsStock(pend.current())
      return setError(stockHeld ? `${res.error} ${HELD_STOCK_HINT}` : res.error)
    }
    if (res.data.status === 'awaiting_payment') {
      notifySuccess('Penjualan dibuat. Menunggu pembayaran pelanggan.')
      if (paymentOf) return onAwaiting(paymentOf, ev)
      // Written and waiting, but its payment could not be read: it is remembered and asked for again, never "paid".
      pend.dispatch(ev)
      return onClose()
    }
    // The register's effect finishes the screen from the store (receipt, cart, fresh prices), also a new screen when
    // this one was left mid-request. The stored bill of a paid order must not come back to be rung again.
    const before = pend.current()
    const after = pend.dispatch({
      type: 'sale_paid',
      key: sendKey,
      sale: {
        id: res.data.id,
        change: Math.max(res.data.change, 0),
        receivableRest: res.data.receivableRest ?? null,
        // Design 57: the same result card for every method.
        receiptNumber: res.data.number ?? null,
        amount: payable,
        ...(method?.name && { method: method.name }),
        ...(ojolApp && { method: `Dibayar lewat ${ojolApp}` }),
        ...(method?.kind === 'cash' && { received: amount }),
      },
    })
    // Only what THIS answer produced: for a key the order moved on from, `completed` is an older sale's (UMK-2053).
    if (paidBy(before, after)?.clearCart) writeCart({ lines: [], note: '' })
    setLimit(undefined)
    // L2-07: no toast here: the result dialog that opens now says it, and a toast on top only repeats it.
  }
  const notice = orderNotice(pend.state)

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      size="xlarge"
      className="md:max-w-4xl [@media(max-height:899px)_and_(max-width:767px)]:max-h-[98dvh]"
      label="Pembayaran"
      closeDisabled={busy}
    >
      {limit && member ? (
        <div className="max-h-[88dvh] overflow-y-auto p-4 sm:p-6">
          <LimitScreen
            memberName={member.name}
            refusal={limit}
            busy={busy}
            pinError={limitPinError}
            offline={credit.state === 'ready' && !!credit.cached}
            onApprove={(pin) => void pay(paidText.trim() ? paid : 0, pin || undefined, !pin)}
            onShrink={() => {
              setPaidText(String(downPaymentForMax(due, limit.maxAllowed)))
              setLimit(undefined)
              setError(undefined)
            }}
            onBack={() => setLimit(undefined)}
            onCash={
              methods.some((m) => m.kind === 'cash')
                ? () => {
                    setMethodId(methods.find((m) => m.kind === 'cash')!.id)
                    setLimit(undefined)
                    setError(undefined)
                  }
                : undefined
            }
          />
        </div>
      ) : ojolApp ? (
        <OjolPay
          app={ojolApp}
          total={due}
          busy={busy}
          error={error}
          errorRef={errorRef}
          notice={notice === null ? null : notice === 'own_sale_open' ? OWN_SALE_OPEN_TEXT : notice === 'held_same' ? HELD_SAME_TEXT : RECORDED_TEXT}
          onClose={onClose}
          onSave={() => void pay(due)}
        />
      ) : (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void pay(paid)
        }}
        className="grid max-h-[88dvh] grid-cols-[minmax(0,1fr)] gap-6 overflow-y-auto p-4 [@media(max-height:899px)_and_(max-width:767px)]:max-h-[96dvh] sm:p-6 md:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)]"
      >
        {/* g68b-02: on a short phone (360x640, 375x667) the buyer source row costs one line, so the sheet gives it back
            from its spacing and the amount label (kept for screen readers, see the amount field), and the keypad stays above Tutup/Bayar. */}
        <div
          className={`min-w-0 space-y-3 ${
            buyerSourceEnabled
              ? '[@media(max-height:719px)_and_(max-width:767px)]:space-y-2 [@media(max-height:659px)_and_(max-width:767px)]:space-y-1.5'
              : ''
          }`}
        >
          {/* r8-01: the notice is the first thing on the sheet; "Simpan tanpa sinyal" replaces Bayar in the sticky row. */}
          {unsent && !busy && (
            <Alert variant="warning" size="small" role="status">
              Tidak ada sinyal. Penjualan ini bisa disimpan di HP dan dikirim otomatis nanti. Nomor struk baru ada setelah
              terkirim.
            </Alert>
          )}
          {isCredit && <KasbonSummary due={due} downPayment={paidText.trim() ? paid : 0} credit={credit} />}
          <div
            className="contents"
            onPointerDown={(e) => {
              pointerPick.current = e.pointerType === 'mouse'
            }}
            // A press on the method already chosen changes nothing; the flag goes once the click is through, so a
            // later arrow-key pick keeps its focus.
            onPointerUp={() => setTimeout(() => (pointerPick.current = false), 0)}
          >
          <MethodCards
            methods={methods}
            value={methodId}
            onChange={pickMethod}
            className={manyMethods ? 'max-sm:hidden' : ''}
          />
          </div>
          {/* g68f-01: on a phone, more than four methods wrap to a second row that the bottom block would cover; one
              dropdown row instead. */}
          {manyMethods && (
            <div className="sm:hidden">
              <Select
                aria-label="Metode pembayaran"
                options={methods.map((m) => ({ value: m.id, label: m.name }))}
                value={methodId}
                onValueChange={(v) => {
                  pickMethod(v)
                  // g68g-01: the list hands focus back to its button when it closes; the amount takes it after, so
                  // a hardware keyboard or a scanner types into it.
                  setTimeout(typeAmount, 0)
                }}
              />
            </div>
          )}
          {isCredit && member && (
            <div className="space-y-1 text-sm">
              {/* g68f-01: the customer row itself rides in the block at the bottom, never under it. */}
              {member && <DebtNotice credit={credit} onRetry={() => creditOf(member.id)} />}
            </div>
          )}
          {/* g68g-03: below 900 px of height the block at the bottom names the subtotal, discount and tax on its total
              line, so this breakdown (which that block would cover at rest) is left out there. */}
          <dl className="space-y-1 text-sm [@media(max-height:899px)]:hidden">
            {/* R9-a1-01: with no tax and no discount Subtotal and Pajak only repeat Total, so a short screen (a phone or
                a 768/800 px laptop, g68c-01) drops them to keep the keypad above the Bayar row. */}
            <div className={`contents ${plainTotal ? '[@media(max-height:899px)]:hidden' : ''}`}>
            <Row label="Subtotal" value={<span className="text-default-brand">{rupiah(subtotal)}</span>} />
            </div>
            {lineDiscount > 0 && (
              <Row label="Diskon baris" value={<span className="text-default-brand">{rupiah(-lineDiscount)}</span>} />
            )}
            {voucher && (
              <Row
                label={`Diskon voucher ${voucher.code}`}
                value={<span className="text-default-brand">{rupiah(-voucher.discount)}</span>}
              />
            )}
            {(lineDiscount > 0 || voucher) && (
              <Row label="Setelah diskon" value={<span className="text-default-brand">{rupiah(afterDiscount)}</span>} />
            )}
            <div className={`contents ${plainTotal ? '[@media(max-height:899px)]:hidden' : ''}`}>
            <Row label={`Pajak ${taxBps / 100}%`} value={<span className="text-default-brand">{rupiah(tax)}</span>} />
            </div>
          </dl>
          {method?.kind === 'debit' && (
            <div className="space-y-2 text-center" aria-label="Bayar dengan EDC">
              <Text variant="h4" weight="bold">
                {rupiah(due)}
              </Text>
              <Alert variant="warning" size="small">
                {edcHint(rupiah(due))}
              </Alert>
              <TextField
                label="Kode persetujuan EDC (boleh kosong)"
                value={edcCode}
                onChange={(e) => setEdcCode(e.target.value)}
                placeholder="Lihat APPR CODE di struk EDC"
                autoComplete="off"
                maxLength={20}
                error={edcCodeError(edcCode)}
              />
            </div>
          )}
          {isStaticQris(method?.kind) && (
            <div className="space-y-3 text-center" aria-label="QRIS toko">
              <Text variant="h4" weight="bold">
                {rupiah(due)}
              </Text>
              {qris.configured ? (
                qrisBroken ? (
                  <p role="alert" className="text-sm text-default-error">
                    {QRIS_LOAD_ERROR}
                  </p>
                ) : (
                  <img
                    src={qrisSrc(qris.version)}
                    alt="Kode QRIS toko"
                    onError={() => setQrisBroken(true)}
                    className="mx-auto size-56 rounded-lg bg-white object-contain"
                  />
                )
              ) : (
                <Alert variant="warning" size="small">
                  <span className="font-semibold">QRIS belum diatur.</span> Unggah kode QRIS toko di{' '}
                  <Link to="/pengaturan" search={{ tab: 'pembayaran' }} className="underline">
                    Pengaturan, tab Pembayaran
                  </Link>
                  .
                </Alert>
              )}
              <p className="text-sm text-default-secondary">{qrisScanHint(rupiah(due))}</p>
              <Alert variant="warning" size="small">
                {QRIS_NO_BANK_CHECK}
              </Alert>
            </div>
          )}
          {step === 'online' && bankList.length > 0 && (
            <fieldset className="space-y-2" aria-label="Bank Virtual Account">
              <legend className="text-sm font-semibold">Pilih bank pelanggan</legend>
              <div className="flex flex-wrap gap-2">
                {bankList.map((b) => (
                  <Chip
                    key={b.code}
                    state={bankCode === b.code ? 'active' : 'default'}
                    disabled={busy}
                    onClick={() => {
                      setBankCode(b.code)
                      setError(undefined)
                    }}
                  >
                    {b.name}
                  </Chip>
                ))}
              </div>
              <p className="text-xs text-default-secondary">
                Nomor VA dibuat khusus untuk bank yang dipilih, jadi tanyakan dulu bank pelanggan.
              </p>
            </fieldset>
          )}
          {/* a3-18: one short line, not a banner that pushes the button down; the setup detail lives in Pembayaran Online. */}
          {step === 'online' && (
            <p className="text-xs text-default-secondary">
              Pelanggan bayar lewat aplikasi bank atau e-wallet. Status masuk sendiri.
            </p>
          )}
          {onlineBlocked && (
            <p className="text-xs text-default-secondary" role="status">
              Pembayaran online ditahan sampai penjualan online sebelumnya selesai diperiksa. Tunai tetap bisa dipakai.
            </p>
          )}
          {!onlineBlocked && hiddenNote && (
            <p className="text-xs text-default-secondary" role="status">
              {hiddenNote.text}{' '}
              {hiddenNote.retry && (
                <Button type="text" size="small" width="auto" onClick={() => void router.invalidate()}>
                  Coba lagi
                </Button>
              )}
            </p>
          )}
          {/* g68-01: above the amount and keypad, so the sticky Tutup/Bayar footer never covers it. */}
          {isCredit && step !== 'confirm' && step !== 'online' && (
            <DueDays days={dueDays} text={dueDaysText} onText={setDueDaysText} disabled={busy} />
          )}
          {!pend.durable && (
            <Alert variant="warning" size="small" role="alert">
              {NOT_STORED_TEXT}
            </Alert>
          )}
          {notice && (
            <Alert variant="warning" size="small" role="alert">
              {notice === 'own_sale_open' ? OWN_SALE_OPEN_TEXT : notice === 'held_same' ? HELD_SAME_TEXT : RECORDED_TEXT}
              {notice === 'recorded' && (
                <ActionRow align="start" className="mt-2">
                  <Button asChild type="outline" color="light" size="small" width="auto">
                    <Link to="/kasir/riwayat">Buka Riwayat</Link>
                  </Button>
                  <Button
                    type="outline"
                    color="light"
                    size="small"
                    width="auto"
                    // not while a request of this page load is still out: its answer says what happened to the sale
                    disabled={busy || !canAck(pend.state)}
                    onClick={() => {
                      pend.dispatch({ type: 'recorded_acked' })
                      setError(undefined)
                    }}
                  >
                    Sudah saya cek: buat penjualan baru
                  </Button>
                  {/* The sale of these lines is already recorded: the cart must not carry them into the next sale (UMK-2053). */}
                  <Button
                    type="outline"
                    color="light"
                    size="small"
                    width="auto"
                    disabled={busy || !canAck(pend.state)}
                    onClick={() => {
                      pend.dispatch({ type: 'recorded_acked' })
                      onClearOrder()
                      setError(undefined)
                      onClose()
                    }}
                  >
                    Sudah tercatat: kosongkan keranjang
                  </Button>
                  {!canAck(pend.state) && (
                    <span className="self-center text-xs" role="status">
                      {WAITING_ANSWER_HINT}
                    </span>
                  )}
                </ActionRow>
              )}
            </Alert>
          )}
          {error === ONLINE_NEEDS_SIGNAL && methods.some((m) => m.kind === 'cash') && (
            <Button
              type="outline"
              color="light"
              width="auto"
              onClick={() => {
                setMethodId(methods.find((m) => m.kind === 'cash')!.id)
                setBankCode('')
                setError(undefined)
              }}
            >
              Terima tunai
            </Button>
          )}
          {isCredit && error === DOWN_PAYMENT_TEXT.pay_cash && methods.some((m) => m.kind === 'cash') && (
            <Button
              type="outline"
              color="light"
              width="auto"
              onClick={() => {
                setMethodId(methods.find((m) => m.kind === 'cash')!.id)
                setError(undefined)
              }}
            >
              Pakai Tunai
            </Button>
          )}
          {busy && step === 'online' && (
            <p className="text-center text-xs text-default-secondary" role="status">
              Membuat {isVaMethod(method?.gatewayMethod) ? 'nomor VA' : 'QRIS'}… tombol dikunci supaya tidak tertagih
              dua kali.
            </p>
          )}
          {/* g68d-01/08: the amount, the keypad, the error and Tutup/Bayar are one block stuck to the bottom of the sheet
              (R7-a1-01 kept Bayar on screen; now the keys stay with it). Whatever the method, tax or Asal pembeli puts
              above it scrolls behind, so no key row ever sits under the footer or below the fold. */}
          <div className="sticky bottom-0 z-10 -mx-4 space-y-2 bg-default-primary px-4 pt-2 pb-1 border-t border-default-primary sm:-mx-6 sm:px-6 [@media(max-height:719px)_and_(max-width:767px)]:space-y-1 [@media(max-height:719px)_and_(max-width:767px)]:pt-1">
            {/* The amount to pay rides with the keypad, so it is on screen whatever scrolls behind (g68d-08). */}
            {/* g68f-01: one or two lines here; the tax and the rounding are named on them, so nothing needed to pay
                hides behind the block (the full breakdown stays above it). */}
            <dl className="space-y-1 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 font-bold">
                <dt>
                  Total
                  {totalParts && (
                    <span className="font-normal text-default-secondary">
                      {' '}
                      <span className="max-sm:hidden">({totalParts})</span>
                      <span className="sm:hidden">({totalPartsShort})</span>
                    </span>
                  )}
                </dt>
                <dd className="text-default-brand">{rupiah(due)}</dd>
              </div>
              {rounding > 0 && (
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 font-bold">
                  <dt>
                    Harus dibayar
                    <span className="font-normal text-default-secondary"> (pembulatan {rupiah(rounding)})</span>
                  </dt>
                  <dd className="text-default-brand">{rupiah(payable)}</dd>
                </div>
              )}
            </dl>
            {isCredit && (
              <dl className="text-sm">
                <MemberRow member={member} onChange={onMemberChange} />
              </dl>
            )}
            {buyerSourceEnabled && (
              <BuyerSourceRow
                value={buyerSource}
                onChange={setBuyerSource}
                disabled={busy}
                onChosen={typeAmount}
              />
            )}
            {step !== 'confirm' && step !== 'online' && (
              <>
                <div ref={amountBox}>
                <TextField
                  label={isCredit ? 'Bayar di muka (boleh kosong)' : 'Uang diterima'}
                  prefix="Rp"
                  inputMode="text"
                  value={paidText}
                  onChange={(e) => setPaidText(formatMoneyInput(e.target.value, paidText))}
                  placeholder="0"
                  error={amountError}
                />
                </div>
                {isCredit && <MoneyPreview value={paidText} />}
                {!isCredit && (
                // g68c-01: "Terbaca" and "Kembalian" share one line that is always there, so the first key pressed never
                // moves the keypad under the cashier's finger.
                <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                  <span role="status" className="font-semibold text-default-primary">
                    {readPaid ? `Terbaca: ${rupiah(readPaid)}` : ''}
                  </span>
                  <span className="ml-auto">
                  <span className="text-default-secondary">{isCredit ? 'Sisa kasbon' : 'Kembalian'} </span>
                  <span
                    className={`font-bold ${change !== null && change < 0 ? 'text-default-error' : 'text-default-success'}`}
                  >
                    {isCredit
                      ? rupiah(Math.max(due - (Number.isNaN(paid) ? 0 : paid), 0))
                      : change === null
                        ? 'Belum diisi'
                        : change < 0
                          ? `Kurang ${rupiah(-change)}`
                          : rupiah(change)}
                  </span>
                  </span>
                </p>
                )}
                {/* L2-04: one row that slides sideways (no wrapping into a second row), each chip on one line and 44px
                    tall ("Uang pas" first). A kasbon has none (design 60): a down payment is typed, never "the whole bill". */}
                {!isCredit && (
                <div
                  className="grid grid-cols-3 gap-2 pb-1 sm:-mx-1 sm:flex sm:snap-x sm:overflow-x-auto sm:px-1 sm:[scrollbar-width:none]"
                  role="group"
                  aria-label="Nominal cepat"
                >
                  <Button
                    width="auto"
                    className="min-h-11 min-w-0 shrink-0 snap-start whitespace-nowrap max-sm:w-full max-sm:px-1!"
                    type={paid === payable ? 'primary' : 'outline'}
                    color={paid === payable ? 'primary' : 'light'}
                    disabled={busy}
                    onClick={() => setPaidText(String(payable))}
                  >
                    Uang pas
                  </Button>
                  {quickAmounts(payable)
                    .filter((n) => n !== payable)
                    .map((n, i) => (
                      <Button
                        width="auto"
                        // R9-a1-02: a phone fits "Uang pas" and two amounts; a third chip was cut off at the edge.
                        className={`min-h-11 min-w-0 shrink-0 snap-start whitespace-nowrap max-sm:w-full max-sm:px-1! ${i >= 2 ? 'max-sm:hidden' : ''}`}
                        key={n}
                        type={paid === n ? 'primary' : 'outline'}
                        color={paid === n ? 'primary' : 'light'}
                        disabled={busy}
                        onClick={() => setPaidText(String(n))}
                      >
                        {rupiah(n)}
                      </Button>
                    ))}
                </div>
                )}
                <div className="grid grid-cols-4 gap-2" aria-label="Papan angka">
                  {NUMPAD.map((k) => (
                    <Button
                      width="auto"
                      key={k}
                      type="ghost"
                      color="light"
                      disabled={busy}
                      className="h-11! min-h-11!"
                      aria-label={k === 'hapus' ? 'Hapus angka' : undefined}
                      onClick={() => setPaidText((t) => numpadEdit(t, k))}
                    >
                      {k === 'hapus' ? '⌫' : k}
                    </Button>
                  ))}
                </div>
              </>
            )}
            <div ref={errorRef}>
              <ErrorText tone={error === ONLINE_NEEDS_SIGNAL ? 'warning' : 'danger'}>{amountError ? undefined : error}</ErrorText>
            </div>
            <ActionRow className="pt-1">
              <Button width="auto" size="large" type="outline" color="light" disabled={busy} onClick={onClose}>
                Tutup
              </Button>
              {unsent && !busy ? (
                <Button width="auto" size="large" onClick={() => keepWithoutSignal()}>
                  Simpan tanpa sinyal
                </Button>
              ) : (
                <Button width="auto" htmlType="submit" size="large" isLoading={busy} disabled={requestOut(pend.state)}>
                  {isCredit ? 'Simpan kasbon' : confirmButtonLabel(method?.kind, method?.gatewayMethod, !!paidText.trim())}
                </Button>
              )}
            </ActionRow>
          </div>
        </div>
        <ul className="hidden min-w-0 space-y-3 md:block" aria-label="Item pesanan">
          {cart.map((l, i) => (
            <li key={entryKey(l)} className="flex justify-between gap-3 text-sm">
              <span>
                <span className="block font-semibold">{l.product.name}</span>
                <span className="text-default-secondary">
                  × {l.qty}
                  {l.unit ? ` ${l.unit}` : ''}
                  {lineAmounts[i]?.label ? ` · ${lineAmounts[i].label}` : ''}
                </span>
              </span>
              {/* UMK-1990: the line at the server's price, after its discount (struck through before it). */}
              <span className="text-right text-default-brand">
                {lineAmounts[i] && lineAmounts[i].net < lineAmounts[i].gross && (
                  <s className="block text-xs text-default-secondary">{rupiah(lineAmounts[i].gross)}</s>
                )}
                {rupiah(lineAmounts[i]?.net ?? l.product.sellingPrice * l.qty)}
              </span>
            </li>
          ))}
          {note && (
            <li className="border-t border-default-primary pt-2 text-sm text-default-secondary">Catatan: {note}</li>
          )}
        </ul>
      </form>
      )}
    </Dialog>
  )
}

/** Design 60: "Jatuh tempo 14 hari. Ubah jatuh tempo" opens a days field for this sale only. */
function DueDays({
  days,
  text,
  onText,
  disabled,
}: {
  days: number
  text: string | null
  onText: (t: string | null) => void
  disabled: boolean
}) {
  if (text === null)
    return (
      <p className="flex flex-wrap items-center gap-x-1 text-xs text-default-secondary">
        {dueText(days)}
        <Button type="text" size="small" width="auto" className="min-h-11" disabled={disabled} onClick={() => onText(String(days))}>
          Ubah jatuh tempo
        </Button>
      </p>
    )
  return (
    <TextField
      label="Jatuh tempo (hari)"
      inputMode="numeric"
      maxLength={3}
      value={text}
      disabled={disabled}
      error={dueDaysError(text)}
      onChange={(e) => onText(e.target.value.replace(/\D/g, ''))}
    />
  )
}

/** `change` is null when it is not known here (a sale found paid after a reload): the receipt has it. */
type PaidSale = PaidSaleInfo

function SuccessDialog({ sale, kitchen, onClose }: { sale?: PaidSale; kitchen: boolean; onClose: () => void }) {
  const navigate = useNavigate()
  // UMK-1987: the receipt offered on WhatsApp, on top of this dialog (the paid sale stays on screen behind it).
  const [sharing, setSharing] = useState(false)
  return (
    <Dialog open={!!sale} onOpenChange={(o) => !o && onClose()} centered size="small" label="Pembayaran berhasil">
      <div className="flex flex-col items-center gap-2 px-6 pb-6 pt-8 text-center">
        {/* Design 79: the tick is drawn once; the buttons below can be pressed while it plays. */}
        <Illustration kind="success" size="sm" />
        <p className="text-default-secondary">Berhasil</p>
        <Text variant="h4" weight="bold">
          {sale ? saleTitle((sale.amount ?? 0) - (sale.receivableRest ?? 0), sale.receivableRest, rupiah) : 'Pembayaran dicatat'}
        </Text>
        {/* Feature 39: today's progress against the owner's optional daily target. */}
        {sale && (
          <div className="w-full text-left">
            <DailyTargetCard />
          </div>
        )}
        {/* Design 57: one result card for every method: total, method, what was handed over and the change (hidden
            at Rp0), the receipt number. A kasbon shows what is left instead of change. */}
        {sale && (
          <dl className="w-full space-y-1 text-sm" aria-label="Rincian penjualan">
            {sale.amount != null && <Row label="Total" value={rupiah(sale.amount)} />}
            {sale.method && <Row label="Metode" value={sale.method} />}
            {sale.received != null && <Row label="Uang diterima" value={rupiah(sale.received)} />}
            {sale.receivableRest ? (
              <Row label="Sisa kasbon" value={rupiah(sale.receivableRest)} />
            ) : (
              sale.change != null && sale.change > 0 && <Row label="Kembalian" value={rupiah(sale.change)} />
            )}
            {sale.receiptNumber != null && <Row label="Struk" value={`#${sale.receiptNumber}`} />}
          </dl>
        )}
        <AppPrintStatus saleId={sale?.id} cash={sale?.received != null} kitchen={kitchen} />
        {/* Three buttons do not fit this small dialog in one row: a column at every width. Secondary first, the
            next sale (the usual step) last. */}
        <ActionRow stacked className="mt-4">
          <Button width="auto" type="outline" color="light" disabled={!sale} onClick={() => setSharing(true)}>
            Kirim struk WhatsApp
          </Button>
          <Button
            width="auto"
            type="outline"
            color="light"
            onClick={() => sale && void navigate({ to: '/kasir/struk/$id', params: { id: sale.id }, search: { print: 1 } })}
          >
            Cetak struk
          </Button>
          {kitchen && (
            <Button
              width="auto"
              type="outline"
              color="light"
              onClick={() => sale && void navigate({ to: '/kasir/tiket/$id', params: { id: sale.id }, search: { print: 1 } })}
            >
              Cetak tiket dapur
            </Button>
          )}
          <Button width="auto" onClick={onClose}>
            Transaksi baru
          </Button>
        </ActionRow>
      </div>
      {sharing && sale && <WhatsappReceiptDialog saleId={sale.id} onClose={() => setSharing(false)} />}
    </Dialog>
  )
}

