import { isRedirect } from '@tanstack/react-router'
import type { ReceiptLineExtras, ReceiptOrder } from './-receipt-order'
import type { KitchenTickets } from './-kitchen-ticket'
import { createServerFn } from '@tanstack/react-start'
import { perPageFor } from '@/lib/paging.server'
import { api } from '@/lib/api.server'
import { forgetMe, getSessionToken, nativeSid, refreshOwner, sameOriginRequest, storeSession } from '@/lib/session.server'
import { sessionKind } from '@/lib/sign-in'
import type { Quote, SaleUnit } from './-helpers'
import type { SalePayment } from './-online'
import { parseWaitingSales, type WaitingSale } from './-shift-helpers'
import { parseOnlineMethods, type Bank, type OnlineMethodsResult } from './-pay-step'
import type { CashTotals } from './-shift-helpers'
import type { QuickProductBody } from './-quick-product'
import { barcodePath, exactMatch } from '@/lib/barcode-scan'
import { tillCodeOf } from './-refusal-code'
import { IDS_PER_LOOKUP, tillProductsPath, type TillCategory } from './-catalog'
import { asTillProduct } from './-stock'
import { storeHeaderOf } from './-store-header-lines'
import type { BuyerSource } from './-buyer-source'

// Server functions for the U3 cashier. pos-api computes every price and total; these only relay.

export type Shift = CashTotals & {
  id: string
  openingCash: number
  openedAt: string
  closedAt: string | null
  countedCash: number | null
  expectedCash: number | null
  cashSales: number | null
  salesCount: number | null
  /** R10 g70-08: sales that brought cash into the drawer, the count beside "Penjualan tunai". */
  cashSalesCount?: number | null
  /** UMK-2385 design 76: what the ojol apps collected for this shift's orders; never drawer cash. */
  platformSales?: number
  difference: number | null
  /** Design 40 screen 7: opened by the owner's first cash action, and when its opening cash was checked. */
  openedAutomatically?: boolean
  openingCheckedAt?: string | null
  /** The automatic opening the owner corrected ("Modal dibetulkan dari Rp…"); null when not corrected. */
  openingCashCorrectedFrom?: number | null
  differenceReason?: string | null
  differenceNote?: string | null
}
export type Product = {
  id: string
  name: string
  sku: string
  /** Base unit name (pcs). */
  unit: string
  sellingPrice: number
  /** UMK-1985: other units, smallest pack first. */
  units: SaleUnit[]
  type: string
  isActive: boolean
  /** On-hand for a tracked product (0 included); null for service and non-stock products. */
  stock: number | null
  lowStockThreshold: number
  category: { id: string; name: string }
  /** UMK-2162: the recipe deducts its ingredients on sale; `stock` is then the portions they make (`asTillProduct`). */
  deductsIngredients?: boolean
  makeable?: number | null
  /** a7-02: stock made ahead in Produksi from a recipe. */
  madeInProduction?: boolean
  // UMK-2163: a variant; the till shows its group as one tile with a size and colour picker.
  variantGroupId?: string | null
  variantGroupName?: string | null
  variantSize?: string | null
  variantColor?: string | null
  /** The product's barcodes, so a scan finds it on the device without signal (plan 2026-12-04-001). */
  barcodes?: string[]
}
export type SaleRow = {
  id: string
  number: number
  cashier: string
  /** a2-12: the customer's name, when the sale has one. */
  memberName?: string | null
  subtotal: number
  discount: number
  voucherDiscount: number
  tax: number
  total: number
  // UMK-1993: cash rounding and what the customer owed (total + rounding)
  rounding: number
  amountDue: number
  paid: number
  change: number
  costTotal?: number
  createdAt: string
  /** UMK-1991: when the sale counts (paid), which is what every day figure and the list use. Absent in old answers. */
  paidAt?: string
  /** UMK-2157: how it was paid and where a refund stands, so the list names one state per row. */
  status?: string
  methodName?: string | null
  refundStatus?: 'pending' | 'succeeded' | 'failed' | null
}
export type SalesSummary = { count: number; revenue: number; discount: number; voucherDiscount: number; rounding: number }
/** UMK-1985: `qty` is in the line's `unit`; `appliedTier` is set when the wholesale price was charged. */
export type ReceiptLine = {
  name: string
  qty: number
  unit: string
  unitQty: number
  baseQty: number
  unitPrice: number
  lineTotal: number
  normalUnitPrice: number
  appliedTier: { minQty: number; price: number } | null
  savings: number
  /** The price was typed with `sales.price_override`: no tier, no savings. */
  manualPrice?: boolean
  /** UMK-1990: the line discount (off `lineTotal`), its percent when given as one, and what the line was charged. */
  discount?: number
  discountPercent?: number | null
  netTotal?: number
  /** PR 72 review: who approved this line's discount or manual price above 30% by PIN, by name. */
  approvedBy?: string | null
} & ReceiptLineExtras
export type Receipt = ReceiptOrder & {
  number: number
  createdAt: string
  cashier: string
  paymentMethod: string
  lines: ReceiptLine[]
  subtotal: number
  /** Every manual discount; `lineDiscount` (UMK-1990) is the lines' part, the rest an order discount. */
  discount: number
  lineDiscount?: number
  /** Who approved a total reduction above 30% by PIN (the order approval), by name. */
  discountApprovedBy?: string | null
  taxBps: number
  tax: number
  total: number
  rounding: number
  amountDue: number
  paid: number
  change: number
  note: string | null
  /** a3-03: the approval code of the EDC machine for a card sale, when the cashier typed it. */
  edcApprovalCode?: string | null
  // U7
  voucherDiscount: number
  memberName: string | null
  /** UMK-1987: the member record's number, for the WhatsApp receipt; null without a member or a number. Never logged. */
  memberPhone?: string | null
  receivableRest: number | null
  /** R5-01: the kasbon's due date (YYYY-MM-DD) for the receipt. */
  receivableDueDate?: string | null
  // UMK-1962: a voided receipt says so
  status: 'completed' | 'void' | 'awaiting_payment' | 'cancelled'
  voidedAt: string | null
  /** Why it was voided (pos-api's reason code); null unless voided. */
  voidReasonCode?: string | null
  /** The gateway says the money went back (refund succeeded); false for a plain void or a refund not done yet. */
  refunded?: boolean
  /** UMK-1991: where the gateway refund of a reversed PG sale stands; null for a plain void or a valid receipt. */
  refundStatus?: 'pending' | 'succeeded' | 'failed' | null
}
export type Result<T = undefined> =
  | { ok: true; data: T }
  | {
      ok: false
      error: string
      errors?: Record<string, string>
      total?: number
      status?: number
      /** UMK-1991: pos-api's stable lower-case code of a 409/503 (merchant_not_active, payment_unavailable, ...). */
      code?: string
      /** UMK-1991: the sale a refused PG sale left behind (cancelled, or still waiting for its payment). */
      saleId?: string
      /** UMK-2044: the sales that hold a shift open (a 409 `sales_awaiting_payment`). */
      waiting?: WaitingSale[]
      /** UMK-2124: seconds until a locked owner PIN can be tried again (a 429). */
      retryAfter?: number
      /** UMK-2162: the ingredient of an `INGREDIENT_SHORT` refusal. */
      ingredient?: string
      /** UMK-2167: a kasbon past the customer's limit (a 409 `credit_limit_exceeded`). */
      creditLimit?: CreditLimitRefusal
    }

/** What "Melewati batas utang" shows (design 60 screen 3). */
export type CreditLimitRefusal = { limit: number; owed: number; amount: number; maxAllowed: number }

const creditLimitOf = (body: Record<string, unknown> | null): CreditLimitRefusal | undefined => {
  if (body?.code !== 'credit_limit_exceeded') return undefined
  const n = (k: string) => (typeof body[k] === 'number' && Number.isSafeInteger(body[k]) ? (body[k] as number) : null)
  const [limit, owed, amount, maxAllowed] = ['limit', 'owed', 'amount', 'maxAllowed'].map(n)
  return limit === null || owed === null || amount === null || maxAllowed === null
    ? undefined
    : { limit, owed, amount, maxAllowed }
}

const ERRORS: Record<number, string> = {
  403: 'Anda tidak punya izin untuk berjualan.',
  404: 'Data tidak ditemukan.',
}

type Refusal = {
  error: string
  errors?: Record<string, string>
  total?: number
  status?: number
  code?: string
  saleId?: string
  waiting?: WaitingSale[]
  retryAfter?: number
  ingredient?: string
  creditLimit?: CreditLimitRefusal
}

/** pos-api's 409/422 bodies are Indonesian and internals-free (`{ message, errors, total? }`): pass them on. */
async function refusalOf(res: Response): Promise<Refusal> {
  // 429: a locked PIN says how long to wait (UMK-2124 "Kembali ke pemilik", the void's owner PIN rule).
  if (res.status === 409 || res.status === 422 || res.status === 429 || res.status === 503) {
    const body = (await res.json().catch(() => null)) as {
      message?: unknown
      errors?: unknown
      total?: unknown
      code?: unknown
      saleId?: unknown
      retryAfter?: unknown
      ingredient?: unknown
    } | null
    return {
      status: res.status,
      error:
        typeof body?.message === 'string' && res.status !== 503
          ? body.message
          : res.status === 503
            ? 'Layanan pembayaran belum menjawab. Coba lagi.'
            : 'Data belum benar. Periksa isian Anda.',
      errors: body?.errors && typeof body.errors === 'object' ? (body.errors as Record<string, string>) : undefined,
      total: typeof body?.total === 'number' ? body.total : undefined,
      code: tillCodeOf(body?.code),
      saleId: typeof body?.saleId === 'string' ? body.saleId : undefined,
      waiting: res.status === 409 ? parseWaitingSales(body) : undefined,
      retryAfter: res.status === 429 && typeof body?.retryAfter === 'number' ? body.retryAfter : undefined,
      // UMK-2162: the ingredient a recipe sale ran short of, for "Tambah stok telur di Pembelian".
      ingredient: typeof body?.ingredient === 'string' ? body.ingredient.slice(0, 100) : undefined,
      creditLimit: res.status === 409 ? creditLimitOf(body as Record<string, unknown> | null) : undefined,
    }
  }
  return { status: res.status, error: ERRORS[res.status] ?? 'Gagal terhubung ke server, coba lagi.' }
}
const errorOf = async (res: Response) => (await refusalOf(res)).error

/** UMK-2124: a helper session reaches only the till's reads; the calls it may not make are not sent (no 403 page). */
const helperSession = () => sessionKind(getSessionToken() ?? '') === 'helper'

async function load<T>(path: string): Promise<T> {
  const res = await api(path)
  if (!res.ok) throw new Error(await errorOf(res))
  return (await res.json()) as T
}

async function send<T>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<Result<T>> {
  const res = await api(path, { method: 'POST', body: JSON.stringify(body), headers }).catch((e: unknown) => {
    if (isRedirect(e)) throw e // the session ended: the screen follows the sign-in redirect
    return null
  })
  if (!res) return { ok: false, status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }
  if (!res.ok) return { ok: false, ...(await refusalOf(res)) }
  return { ok: true, data: (await res.json()) as T }
}

/** What the drawer held at the store's last close, and who closed it (a4-08). */
export type LastClosing = { countedCash: number; closedAt: string; closedBy: string }

export const loadCashier = createServerFn().handler(async () => {
  const { shift, discountPinRequired, lastClosing } = await load<{
    shift: (Shift & { expectedCash: number; revenue?: number }) | null
    discountPinRequired?: boolean
    lastClosing?: LastClosing | null
  }>('/shifts/current')
  // UMK-2123: a solo owner's big discount needs no PIN. Absent (an older pos-api): the PIN is asked as before.
  const pinRequired = discountPinRequired !== false
  const noQris = { configured: false, version: '' }
  if (!shift)
    return { shift: null, lastClosing: lastClosing ?? null, pinRequired, products: [], productsTotal: 0, categories: [] as TillCategory[], taxBps: 0, buyerSourceEnabled: false, methods: [] as PaymentMethod[], qris: noQris, chargeable: [] as string[], onlineUnavailable: false, banks: {} as Record<string, Bank[]> }
  // Plan 2026-12-04-001: the first page of what the till sells, with the categories that have something to sell. A
  // search, a category or "Muat lagi" asks pos-api for the rest (`searchTillProducts`).
  const [page, settings, methods, profile, chargeable] = await Promise.all([
    load<{ data: Product[]; total: number; categories?: TillCategory[] }>(tillProductsPath({ facets: true })),
    load<{ taxBps: number; buyerSourceEnabled?: boolean }>('/sales/settings'),
    load<{ data: PaymentMethod[] }>('/payment-methods'),
    // UMK-1992: any session reads the profile; only the QRIS flag and a cache-busting stamp are used here.
    load<{ qrisConfigured: boolean; updatedAt: string | null }>('/store/profile'),
    // UMK-1991: the gateway methods the store may charge now. A failure hides the online methods, never the till.
    // A helper never sells online (UMK-2124): not asked.
    helperSession() ? Promise.resolve<OnlineMethodsResult>({ methods: [], banks: {}, unavailable: false }) : chargeableMethods(),
  ])
  return {
    shift,
    lastClosing: null as LastClosing | null,
    pinRequired,
    products: page.data.map(asTillProduct),
    productsTotal: page.total,
    categories: page.categories ?? [],
    taxBps: settings.taxBps,
    // V3-08: the pay screen asks "Pembeli tahu dari" only while the store turned it on.
    buyerSourceEnabled: settings.buyerSourceEnabled === true,
    methods: methods.data,
    qris: { configured: profile.qrisConfigured, version: profile.updatedAt ?? '' },
    chargeable: chargeable.methods,
    onlineUnavailable: chargeable.unavailable,
    banks: chargeable.banks,
  }
})

export type TillPage = { data: Product[]; total: number }

/**
 * A till read whose failure is an answer, never a throw (persona retest pr252-01): pos-api refusing or failing gives its
 * status, and pos-api out of reach from pos-web gives status 0. Only a call that never reached pos-web throws, which
 * is what lets the till tell "no signal" (answer from the device) from a server error (say so).
 */
async function read<T>(path: string): Promise<Result<T>> {
  const res = await api(path).catch((e: unknown) => {
    if (isRedirect(e)) throw e // the session ended: the screen follows the sign-in redirect
    return null
  })
  if (!res) return { ok: false, status: 0, error: 'Server toko tidak menjawab. Coba lagi sebentar lagi.' }
  if (!res.ok) return { ok: false, ...(await refusalOf(res)) }
  const body = (await res.json().catch(() => null)) as T | null
  return body === null ? { ok: false, status: 502, error: 'Jawaban server tidak terbaca. Coba lagi.' } : { ok: true, data: body }
}

/** Plan 2026-12-04-001 D3: one page of what the till sells matching a search and a category (pos-api searches). */
export const searchTillProducts = createServerFn()
  .validator((d: { q: string; categoryId: string; page: number }) => d)
  .handler(async ({ data }): Promise<Result<TillPage>> => {
    const page = Number.isInteger(data.page) && data.page > 0 ? Math.min(data.page, 1000) : 1
    const r = await read<TillPage>(tillProductsPath({ q: String(data.q ?? ''), categoryId: String(data.categoryId ?? ''), page }))
    return r.ok ? { ok: true, data: { data: r.data.data.map(asTillProduct), total: r.data.total } } : r
  })

/** D5: the till's products with these ids (a saved cart or a reopened hold past the first page). */
export const loadTillProductsByIds = createServerFn()
  .validator((ids: string[]) => (Array.isArray(ids) ? ids.filter((x) => typeof x === 'string' && UUID.test(x)).slice(0, IDS_PER_LOOKUP) : []))
  .handler(async ({ data }): Promise<Result<Product[]>> => {
    if (data.length === 0) return { ok: true, data: [] }
    const r = await read<TillPage>(tillProductsPath({ ids: data }))
    return r.ok ? { ok: true, data: r.data.data.map(asTillProduct) } : r
  })

/** D6: the sellable rows of one variant group, wherever they sit in the list. */
export const loadVariantRows = createServerFn()
  .validator((groupId: string) => (typeof groupId === 'string' && UUID.test(groupId) ? groupId : ''))
  .handler(async ({ data }): Promise<Result<Product[]>> => {
    if (!data) return { ok: true, data: [] }
    const r = await read<TillPage>(tillProductsPath({ variantGroupId: data }))
    return r.ok ? { ok: true, data: r.data.data.map(asTillProduct) } : r
  })

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function chargeableMethods(): Promise<OnlineMethodsResult> {
  const res = await api('/online-payments/methods').catch(() => null)
  // no answer at all or a 5xx (payment-api down): say so, not "not active"
  if (!res || res.status >= 500) return { methods: [], banks: {}, unavailable: true }
  if (!res.ok) return { methods: [], banks: {}, unavailable: false }
  return { ...parseOnlineMethods(await res.json().catch(() => null)), unavailable: false }
}

export const openShift = createServerFn({ method: 'POST' })
  .validator((openingCash: number) => openingCash)
  .handler(({ data }) => send<Shift>('/shifts/open', { openingCash: data }))

// UMK-2122: `ownerTakes`, the cash the solo owner takes home at "Tutup hari" (pos-api writes it as "Diambil pemilik").
export const closeShift = createServerFn({ method: 'POST' })
  .validator((d: { countedCash: number; ownerTakes?: number; shiftId?: string; differenceReason?: string; differenceNote?: string }) => d)
  .handler(({ data }) => send<Shift & { ownerTakes?: number; revenue?: number; grossProfit?: number }>('/shifts/current/close', data))

/** Design 40 screen 7: "Sudah benar" (no amount) or "Betulkan modal" for an automatically opened shift. */
export const checkOpening = createServerFn({ method: 'POST' })
  .validator((d: { shiftId: string; openingCash?: number }) => d)
  .handler(({ data }) => send<Shift>('/shifts/current/opening', data))

/**
 * UMK-2124 "Serahkan ke pembantu": the owner's PIN parks this device's owner session (pos-api refuses to refresh the
 * native session until the PIN ends the handover) and the cookie now holds the helper's sales-only token.
 */
export const startHelper = createServerFn({ method: 'POST' })
  .validator((d: { pin: string; name?: string }) => d)
  .handler(async ({ data }) => {
    if (!sameOriginRequest()) return crossSite()
    const parkedSid = nativeSid()
    const res = await send<{ sessionToken: string; expiresIn: number; helper: { id: string; name: string | null; expiresAt: string } }>(
      '/helper/start',
      { ...data, ...(parkedSid ? { parkedSid } : {}) },
    )
    if (!res.ok) return res
    storeSession({ sessionToken: res.data.sessionToken, expiresIn: res.data.expiresIn })
    forgetMe() // the owner's last /tenant/me must never render for the helper
    return { ok: true as const, data: res.data.helper }
  })

/** UMK-2124 "Kembali ke pemilik": the owner's PIN ends the handover and the cookie holds the owner's session again. */
export const endHelper = createServerFn({ method: 'POST' })
  .validator((d: { pin: string }) => d)
  .handler(async ({ data }) => {
    if (!sameOriginRequest()) return crossSite()
    const res = await send<{ sessionToken: string; expiresIn: number }>('/helper/end', data)
    if (!res.ok) return res
    storeSession(res.data)
    forgetMe()
    // The owner's native session slept in the httpOnly cookie while the helper sold: refresh it now, so UMKMall
    // rotates its refresh token (where it does) and the one the helper's device held is spent. Best effort: a failure
    // leaves the owner signed in on the token just stored.
    await refreshOwner().catch(() => null)
    return { ok: true as const, data: undefined }
  })

/** The owner ends a handover from a fresh WhatsApp sign-in, when the helper's device cannot be reached. */
export const closeHelper = createServerFn({ method: 'POST' }).handler(() =>
  sameOriginRequest() ? send<{ ended: true }>('/helper/close', {}) : crossSite(),
)

/** A session swap asked from another site (no same-origin POST): refused, nothing sent to pos-api. */
const crossSite = () => ({ ok: false as const, status: 403, error: 'Permintaan ditolak. Muat ulang halaman lalu coba lagi.' })

/** UMK-1990: a line's discount (percent or rupiah, sales.price_override) and, above 30%, its PIN approval. */
type LineDiscountFields = { discountPercent?: number; discountAmount?: number }
/** A manual unit price (sales.price_override, ruling 2026-11-26); more than 30% below the server's needs an approval. */
type ManualPrice = { price?: number }
export type SaleInput = {
  key: string
  lines: ({ productId: string; qty: number; unit?: string; discountApprovalId?: string } & LineDiscountFields &
    ManualPrice)[]
  paid: number
  note?: string
  // U7: member (required for a kasbon method), voucher code, payment method (default Tunai).
  memberId?: string
  voucherCode?: string
  paymentMethodId?: string
  /** UMK-2037: the bank of a virtual account sale (a code of `GET /online-payments/methods`); none for any other. */
  bank?: string
  /** UMK-2166: a kasbon's due date in days, when the cashier changed it for this sale. */
  dueDays?: number
  /** UMK-2167: the owner's PIN that lets a kasbon pass the customer's limit. */
  ownerPin?: string
  /** a3-03: the EDC machine's approval code of a card sale (debit kind only). */
  edcApprovalCode?: string
  /** V3-08: where the buyer heard of the store, when the store asks and the cashier picked one. */
  buyerSource?: BuyerSource
  /** UMK-2385 design 76: order type, ojol app and code, table number or name (pos-api checks the pairs). */
  orderType?: 'dine_in' | 'takeaway' | 'ojol'
  ojolApp?: 'gofood' | 'grabfood' | 'shopeefood'
  ojolRef?: string
  tableLabel?: string
}
export const createSale = createServerFn({ method: 'POST' })
  .validator((d: SaleInput) => d)
  .handler(({ data: { key, ...body } }) =>
    send<{
      id: string
      number?: number
      change: number
      receivableRest?: number | null
      /** UMK-1991: `awaiting_payment` with `payment` for a QRIS or VA sale; read it again with `parsePayment`. */
      status?: string
      payment?: SalePayment
    }>('/sales', body, { 'idempotency-key': key }),
  )

/** The server's price of the cart (unit and wholesale tier), nothing written. Only pos-api prices a sale. */
export const quoteCart = createServerFn({ method: 'POST' })
  .validator(
    (d: {
      lines: ({ productId: string; qty: number; unit?: string } & LineDiscountFields)[]
      memberId?: string
      /** UMK-2385: an ojol order is priced with the products' ojol price. */
      orderType?: 'dine_in' | 'takeaway' | 'ojol'
    }) => d,
  )
  // a6-18: the customer is sent so a wholesale customer's prices come back.
  .handler(({ data }) =>
    send<Quote>('/sales/quote', {
      lines: data.lines,
      ...(data.memberId ? { memberId: data.memberId } : {}),
      ...(data.orderType ? { orderType: data.orderType } : {}),
    }),
  )

/** The store's printed header (UMK-2147); `null` when the profile could not be read, so the page says so. */
export type StoreHeaderData = {
  name: string | null
  address: string | null
  phone?: string | null
  /** F9-08: the store's own last line; the receipt says "Terima kasih" without one. */
  receiptFooter?: string | null
  /** F9-08: the receipt printer's paper in mm (58 when unknown). */
  receiptPaperWidth?: number
  hasLogo: boolean
}

/** The receipt, dated by when the sale was paid (`paidAt`, UMK-1991) when `GET /sales/:id` says so; else by creation. */
export const loadReceipt = createServerFn()
  .validator((id: string) => id)
  .handler(async ({ data }): Promise<Receipt & { paidAt: string | null; store: StoreHeaderData | null }> => {
    const id = encodeURIComponent(data)
    const [receipt, meta, store] = await Promise.all([
      load<Receipt>(`/sales/${id}/receipt`),
      // A helper reads its own receipt only (UMK-2124); its sale was paid when rung up, so `createdAt` dates it.
      helperSession()
        ? null
        : api(`/sales/${id}`)
            .then((r) => (r.ok ? (r.json() as Promise<{ paidAt?: unknown }>) : null))
            .catch(() => null),
      api('/store/profile')
        .then((r) => (r.ok ? (r.json() as Promise<Partial<Record<keyof StoreHeaderData, unknown>>>) : null))
        .catch(() => null),
    ])
    return {
      ...receipt,
      paidAt: typeof meta?.paidAt === 'string' ? meta.paidAt : null,
      store: store ? storeHeaderOf(store) : null,
    }
  })

export type HistoryQuery = { page: number; perPage?: number; from?: string; to?: string; q?: string }
export const loadHistory = createServerFn()
  .validator((q: HistoryQuery) => q)
  .handler(async ({ data: { page, from, to, q, ...d } }) => {
    const perPage = perPageFor(d.perPage)
    const qs = new URLSearchParams({ page: String(page), perPage: String(perPage) })
    if (from) qs.set('from', from)
    if (to) qs.set('to', to)
    if (q) qs.set('q', q)
    const res = await load<{ data: SaleRow[]; total: number; summary: SalesSummary }>(`/sales?${qs}`)
    return { ...res, page, perPage }
  })

export const loadCurrentShift = createServerFn().handler(() =>
  load<{
    shift:
      | (Shift & {
          expectedCash: number
          cashSales: number
          salesCount: number
          /** UMK-2122: the shift's sale totals and gross profit (tax excluded), less its voids. */
          revenue?: number
          grossProfit?: number
        })
      | null
  }>('/shifts/current'),
)

export { rupiah } from '@/components/pos-page'

// ---- U7: member picker, voucher check, payment methods ----

export type PaymentMethod = {
  id: string
  name: string
  kind: 'cash' | 'debit' | 'credit' | 'wallet' | 'online'
  /** UMK-1991: payment-api's method of an `online` method (fake_qris, fake_va); null for every other kind. */
  gatewayMethod?: string | null
}
export type MemberOption = { id: string; name: string; code: string }

/** Name and code only (GET /members/picker, sales.create): the till never loads phone or address. */
export const pickMembers = createServerFn()
  .validator((q: string) => q)
  .handler(
    async ({ data }) => (await load<{ data: MemberOption[] }>(`/members/picker?q=${encodeURIComponent(data)}`)).data,
  )

/** One page of what the till keeps for the offline check (GET /members/offline-snapshot): amounts only. */
export type SnapshotRow = MemberOption & MemberCredit
export const loadOfflineSnapshot = createServerFn()
  .validator((after: string) => after)
  .handler(({ data }) =>
    load<{ data: SnapshotRow[]; next: string | null }>(`/members/offline-snapshot${data ? `?after=${encodeURIComponent(data)}` : ''}`),
  )

/** The kasbon summary of a picked customer (UMK-2166/2167, GET /members/:id/credit): amounts only. */
export type MemberCredit = { owed: number; overdueDays: number; creditLimit: number | null; defaultDueDays: number }

export const loadMemberCredit = createServerFn()
  .validator((id: string) => id)
  .handler(({ data }) => load<MemberCredit>(`/members/${encodeURIComponent(data)}/credit`))

/** A customer added at the till (UMK-2153, POST /members/quick): the same fields as the picker's rows. */
export type QuickMemberResult =
  | { ok: true; member: MemberOption }
  | { ok: false; status: number; error: string; errors?: Record<string, string>; existing?: MemberOption & { phone: string | null } }

export const addMember = createServerFn({ method: 'POST' })
  .validator((d: { name: string; phone?: string }) => d)
  .handler(async ({ data }): Promise<QuickMemberResult> => {
    const res = await api('/members/quick', { method: 'POST', body: JSON.stringify(data) }).catch((e: unknown) => {
      if (isRedirect(e)) throw e
      return null
    })
    if (!res) return { ok: false, status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }
    if (res.ok) return { ok: true, member: (await res.json()) as MemberOption }
    const body = (await res.json().catch(() => null)) as {
      message?: unknown
      errors?: unknown
      existing?: { id?: unknown; name?: unknown; code?: unknown; phone?: unknown }
    } | null
    const existing =
      res.status === 409 && typeof body?.existing?.id === 'string' && typeof body.existing.name === 'string'
        ? {
            id: body.existing.id,
            name: body.existing.name,
            code: typeof body.existing.code === 'string' ? body.existing.code : '',
            phone: typeof body.existing.phone === 'string' ? body.existing.phone : null,
          }
        : undefined
    return {
      ok: false,
      status: res.status,
      error:
        typeof body?.message === 'string' && (res.status === 409 || res.status === 422)
          ? body.message
          : res.status === 403
            ? 'Anda tidak punya izin menambah pelanggan.'
            : 'Pelanggan belum bisa ditambahkan. Coba lagi.',
      errors: body?.errors && typeof body.errors === 'object' ? (body.errors as Record<string, string>) : undefined,
      existing,
    }
  })

/** The discount `code` gives on `amount`, without taking quota; the sale re-validates and takes it. */
export const checkVoucher = createServerFn({ method: 'POST' })
  .validator((d: { code: string; amount: number }) => d)
  .handler(({ data }) => send<{ discount: number }>('/vouchers/check', data))

/** UMK-2130 "Produk cepat": made from the till (catalog.manage); pos-api answers the product it made. */
export const createQuickProduct = createServerFn({ method: 'POST' })
  .validator((d: QuickProductBody) => d)
  .handler(async ({ data }): Promise<Result<Product>> => {
    const r = await send<Omit<Product, 'stock'>>('/catalog/products/quick', data)
    // A non-stock product tracks no stock: the till's grid shows no count for it.
    return r.ok ? { ok: true, data: { ...r.data, stock: null } } : r
  })

/**
 * UMK-1986: the active product the till sells whose barcode equals `data`, or null (an unknown code is a normal answer,
 * not an error). pos-api's own catalogue list does the lookup, scoped to the session's store, with its exact `barcode`
 * filter (a short code such as "1234" no longer matches every longer code that contains it); the match is checked
 * here again.
 */
export const findProductByBarcode = createServerFn()
  .validator((code: string) => code)
  .handler(async ({ data }): Promise<Result<Product | null>> => {
    const page = await read<{ data: (Product & { barcodes: string[] })[] }>(barcodePath(data))
    if (!page.ok) return page
    const found = exactMatch(page.data.data.filter((p) => p.isActive), data)
    return { ok: true, data: found ? asTillProduct(found) : null }
  })

/** UMK-2155 "Tahan keranjang": a cart put aside on the server (POST /holds). Not a sale: no stock, no number of a receipt. */
export type HeldCart = {
  id: string
  number: number
  itemCount: number
  createdAt: string
  stale: boolean
  heldBy: string
  /** Name of the first item and the list-price total (before discounts), to tell holds apart. */
  firstItem: string | null
  estimatedTotal: number
}
export type TakenHold = {
  id: string
  number: number
  cart: {
    lines: { productId: string; qty: number; unit?: string | null }[]
    note: string
    discounts: Record<string, { kind: string; value: number }>
    /** F2-02: absent on a hold made before it was kept. */
    voucherCode?: string | null
    /** g68-02: absent on a hold made before it was kept. */
    buyerSource?: BuyerSource | null
  }
  member: MemberOption | null
}
type HoldResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

const holdCall = async <T>(path: string, init?: { method: string; body?: unknown; headers?: Record<string, string> }): Promise<HoldResult<T>> => {
  const res = await api(path, {
    method: init?.method ?? 'GET',
    ...(init?.headers ? { headers: init.headers } : {}),
    ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  }).catch((e: unknown) => {
    if (isRedirect(e)) throw e
    return null
  })
  if (!res) return { ok: false, status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: unknown } | null
    return {
      ok: false,
      status: res.status,
      error: typeof body?.message === 'string' && res.status === 409 ? body.message : (await refusalOf(res)).error,
    }
  }
  return { ok: true, data: res.status === 204 ? (undefined as T) : ((await res.json()) as T) }
}

export const listHolds = createServerFn().handler(() => holdCall<{ data: HeldCart[] }>('/holds'))

export const holdCart = createServerFn({ method: 'POST' })
  .validator(
    (d: {
      lines: { productId: string; qty: number; unit?: string | null }[]
      note: string
      discounts: Record<string, { kind: string; value: number }>
      memberId: string | null
      voucherCode: string | null
      buyerSource: BuyerSource | null
      /** One per tap: a retry of the same tap returns the first hold instead of making a second. */
      key?: string
    }) => d,
  )
  .handler(({ data: { key, ...body } }) =>
    holdCall<{ id: string; number: number }>('/holds', { method: 'POST', body, ...(key && { headers: { 'idempotency-key': key } }) }),
  )

export const takeHold = createServerFn({ method: 'POST' })
  .validator((id: string) => id)
  .handler(({ data }) => holdCall<TakenHold>(`/holds/${encodeURIComponent(data)}/take`, { method: 'POST' }))

export const deleteHold = createServerFn({ method: 'POST' })
  .validator((id: string) => id)
  .handler(({ data }) => holdCall<undefined>(`/holds/${encodeURIComponent(data)}`, { method: 'DELETE' }))

// UMK-2385 design 77: a sale's kitchen tickets (read like its receipt) and the device's word that it printed one.
export const loadKitchenTickets = createServerFn()
  .validator((id: string) => id)
  .handler(async ({ data }): Promise<Result<KitchenTickets>> => {
    const res = await api(`/sales/${encodeURIComponent(data)}/kitchen-tickets`).catch((e: unknown) => {
      if (isRedirect(e)) throw e
      return null
    })
    if (!res) return { ok: false, error: '', status: 0 }
    if (!res.ok) return { ok: false, ...(await refusalOf(res)), status: res.status }
    return { ok: true, data: (await res.json()) as KitchenTickets }
  })

export const markTicketPrinted = createServerFn({ method: 'POST' })
  .validator((d: { saleId: string; stationId: string; kind: 'order' | 'void' }) => d)
  .handler(async ({ data }): Promise<boolean> => {
    const res = await api(
      `/sales/${encodeURIComponent(data.saleId)}/kitchen-tickets/${encodeURIComponent(data.stationId)}/printed`,
      { method: 'POST', body: JSON.stringify({ kind: data.kind }) },
    ).catch((e: unknown) => {
      if (isRedirect(e)) throw e
      return null
    })
    return !!res?.ok
  })
