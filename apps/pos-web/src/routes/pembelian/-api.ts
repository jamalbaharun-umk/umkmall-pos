import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import type { PageSearch } from '@/lib/paging'
import { pageParams } from '@/lib/paging.server'
import type { PayFilter } from './-debt'
import { api } from '@/lib/api.server'
import { searchPath, type PickerUse } from '@/lib/product-search'
import type { Payment, PaymentStatus, PaySource, Refund, RefundDestination, Return } from './-debt'
import type { BuyUnit, Drawer, lineBody, ProductUnits } from './-received'

// Server functions for the U6 screens (pemasok, pembelian, stok opname). pos-api validates and computes
// every total; these only relay. Mutations return a Result instead of throwing, for forms.

export type Supplier = { id: string; name: string; phone: string | null; address: string | null }
export type OrderStatus = 'draft' | 'approved' | 'cancelled'
export type OrderSummary = {
  id: string
  /** "PB-0012" (UMK-1970). */
  code?: string
  status: OrderStatus
  supplierName: string
  paymentMethod: string | null
  total?: number // absent without purchasing.manage / reports.view, like every money figure below
  createdAt: string
  approvedAt?: string | null
  dueDate: string | null
  dueInDays: number | null
  paid?: number
  returned?: number
  /** Still owed; null for a draft or cancelled purchase. */
  remaining?: number | null
  credit?: number
  /** Of the credit, what the supplier handed back, and what is still to come back (UMK-1970 additions). */
  refunded?: number
  refundDue?: number
  paymentStatus: PaymentStatus | null
  overdueDays: number | null
}
export type DebtSummary = { total: number; overdue: number; dueSoon: number; openCount: number; overdueCount: number }
export type Order = OrderSummary & {
  note: string | null
  approvedAt: string | null
  supplierId: string
  lines: {
    id: string
    productId: string
    productName: string
    sku: string
    qty: number
    unitCost?: number
    /** Best-before date of the batch this line becomes (`YYYY-MM-DD`), null when it does not expire. */
    expiresAt: string | null
    /** Units sent back so far, and what is left in the line's stock batch (the most a return may take). */
    returnedQty: number
    returnable: number
    /** Feature 61: bought per a unit ("Dus" of `unitQty`): the count and price per that unit, and the invoice money. */
    unitName?: string | null
    unitQty?: number | null
    unitCount?: number | null
    unitPrice?: number | null
    lineTotal?: number
  }[]
  payments?: Payment[]
  returns?: Return[]
  refunds?: Refund[]
}
export type OpnameSummary = { id: string; status: 'draft' | 'approved'; note: string | null; createdAt: string }
export type Opname = OpnameSummary & {
  approvedAt: string | null
  lines: {
    id: string
    productName: string
    sku: string
    systemQty: number
    countedQty: number
    difference: number
    reason: string | null
  }[]
}
export type StockProduct = { id: string; name: string; sku: string; costPrice: number; deductsIngredients?: boolean; untracked?: boolean }
export type Result = { ok: true; id?: string } | { ok: false; error: string; errors?: Record<string, string>; status?: number }

const ERRORS: Record<number, string> = {
  403: 'Anda tidak punya izin untuk ini.',
  404: 'Data tidak ditemukan, mungkin sudah dihapus.',
  422: 'Data belum benar. Periksa isian Anda.',
}

async function load<T>(path: string): Promise<T> {
  const res = await api(path)
  if (!res.ok) throw new Error(ERRORS[res.status] ?? 'Gagal memuat data.')
  return (await res.json()) as T
}

async function mutate(path: string, method: string, body?: unknown): Promise<Result> {
  const res = await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
  if (res.ok) {
    const json = (await res.json().catch(() => ({}))) as { id?: string }
    return { ok: true, id: json.id }
  }
  const err = (await res.json().catch(() => ({}))) as { message?: unknown; errors?: unknown }
  // 409 and 422 carry a safe Indonesian message and per-field errors from pos-api.
  if ((res.status === 409 || res.status === 422) && typeof err.message === 'string')
    return {
      ok: false,
      status: res.status,
      error: err.message,
      errors: err.errors && typeof err.errors === 'object' ? (err.errors as Record<string, string>) : undefined,
    }
  return { ok: false, status: res.status, error: ERRORS[res.status] ?? 'Gagal menyimpan, coba lagi.' }
}

const enc = encodeURIComponent

// Stock-tracked products for the line pickers: one searched page (name, SKU or barcode), never the whole catalogue.
type ProductPage = { data: StockProduct[]; total: number }
type ProductRow = StockProduct & { type?: string }
async function stockProducts(q = '', use: PickerUse = 'stock'): Promise<ProductPage> {
  const page = await load<{ data: ProductRow[]; total: number }>(searchPath(q, use))
  return {
    data: page.data.map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      costPrice: p.costPrice,
      ...(p.deductsIngredients ? { deductsIngredients: true } : {}),
      ...(p.type === 'non_stock' ? { untracked: true } : {}),
    })),
    total: page.total,
  }
}

async function productsForForm(use: PickerUse = 'stock') {
  const page = await stockProducts('', use)
  return { products: page.data, productTotal: page.total }
}

export const searchStockProducts = createServerFn()
  .validator((d: { q: string; use?: PickerUse }) => ({ q: String(d.q ?? ''), use: d.use === 'purchase' ? ('purchase' as const) : ('stock' as const) }))
  .handler(({ data }) => stockProducts(data.q, data.use))

/** a6-08: every stocked product of a category (or of the store), name order, with its stock, for a count list. */
export const loadCountList = createServerFn()
  .validator((d: { categoryId?: string }) => ({ categoryId: d.categoryId || undefined }))
  .handler(async ({ data }) => {
    type Row = { id: string; name: string; sku: string; unit: string; stock: number | null }
    const out: Row[] = []
    for (let page = 1; page <= COUNT_LIST_PAGES; page++) {
      const qs = new URLSearchParams({ use: 'stock', sort: 'name', perPage: '100', page: String(page) })
      if (data.categoryId) qs.set('categoryId', data.categoryId)
      const res = await load<{ data: Row[]; total: number }>(`/catalog/products?${qs}`)
      out.push(...res.data.map((p) => ({ id: p.id, name: p.name, sku: p.sku, unit: p.unit, stock: p.stock ?? null })))
      if (out.length >= res.total || res.data.length === 0) break
    }
    return out
  })
/** At most 1,000 products in one count list; a bigger store counts by category. */
const COUNT_LIST_PAGES = 10

/** a6-08: the stocked product with this exact barcode or SKU, for a scan on the count list. */
export const findCountProduct = createServerFn()
  .validator((code: string) => String(code ?? '').trim().slice(0, 64))
  .handler(async ({ data }) => {
    if (!data) return null
    type Row = { id: string; name: string; sku: string; unit: string; stock: number | null }
    for (const key of ['barcode', 'sku']) {
      const res = await load<{ data: Row[] }>(`/catalog/products?use=stock&perPage=1&${key}=${enc(data)}`)
      const p = res.data[0]
      if (p) return { id: p.id, name: p.name, sku: p.sku, unit: p.unit, stock: p.stock ?? null }
    }
    return null
  })

/** The count form's category choice starts with the first 20 by name (design 71 rule 6); the rest are searched. */
export const loadCountCategories = createServerFn().handler(
  async () => (await load<{ data: { id: string; name: string }[] }>('/catalog/categories?page=1&perPage=20')).data,
)

export const loadSuppliers = createServerFn().handler(async () => (await load<{ data: Supplier[] }>('/suppliers')).data)

/** One page of suppliers for the Pemasok list (design 71); `q` matches the name or the phone on the server. */
export const loadSupplierPage = createServerFn()
  .validator((d: PageSearch & { q?: string }) => d)
  .handler(async ({ data }) => {
    const q = new URLSearchParams(pageParams(data.page, data.perPage))
    if (data.q) q.set('q', data.q)
    return load<{ data: Supplier[]; total: number; page: number; perPage: number }>(`/suppliers?${q}`)
  })

export const saveSupplier = createServerFn({ method: 'POST' })
  .validator((d: { id?: string; name: string; phone: string | null; address: string | null }) => d)
  .handler(({ data: { id, ...body } }) =>
    id ? mutate(`/suppliers/${enc(id)}`, 'PATCH', body) : mutate('/suppliers', 'POST', body),
  )

export const deleteSupplier = createServerFn({ method: 'POST' })
  .validator((id: string) => id)
  .handler(({ data }) => mutate(`/suppliers/${enc(data)}`, 'DELETE'))

export type OrderSearch = PageSearch & { pay?: PayFilter; status?: 'draft' | 'approved' | 'cancelled'; from?: string; to?: string }

/** One page of purchases, filtered by pos-api (design 71); the debt summary covers every purchase. */
export const loadOrders = createServerFn()
  .validator((d: OrderSearch) => d)
  .handler(async ({ data }) => {
    const q = new URLSearchParams(pageParams(data.page, data.perPage))
    if (data.pay && data.pay !== 'semua') q.set('pay', data.pay)
    if (data.status) q.set('status', data.status)
    if (data.from) q.set('from', data.from)
    if (data.to && (!data.from || data.to >= data.from)) q.set('to', data.to)
    const body = await load<{ data: OrderSummary[]; total: number; page: number; perPage: number; summary?: DebtSummary }>(
      `/purchasing/orders?${q}`,
    )
    return { orders: body.data, total: body.total, page: body.page, perPage: body.perPage, summary: body.summary ?? null }
  })

/**
 * The drawer as "Simpan pembelian" sees it (feature 61). /shifts/current needs sales.create: without it the person
 * cannot pay from a drawer (`canUse` false). `autoOpen`: pos-api opens the solo owner's shift itself.
 */
async function drawerState(): Promise<Drawer> {
  const res = await api('/shifts/current').catch(() => null)
  if (!res?.ok) return { canUse: false, open: false, autoOpen: false }
  const body = (await res.json().catch(() => ({}))) as { shift?: unknown; autoOpen?: boolean }
  return { canUse: true, open: !!body.shift, autoOpen: body.autoOpen === true }
}

/** The supplier picker's search (design 71 rule 6): the first 20 matches of name or phone. */
export const searchSuppliers = createServerFn()
  .validator((q: string) => q)
  .handler(async ({ data }) => (await load<{ data: Supplier[] }>(`/suppliers?page=1&perPage=20&q=${enc(data)}`)).data)

export const loadOrderForm = createServerFn().handler(async () => {
  const [suppliers, products, drawer] = await Promise.all([
    // The picker starts with the first 20 by name and searches the rest (design 71 rule 6).
    load<{ data: Supplier[] }>('/suppliers?page=1&perPage=20'),
    productsForForm('purchase'),
    drawerState(),
  ])
  return { suppliers: suppliers.data, ...products, drawer }
})

export const loadDrawer = createServerFn().handler(() => drawerState())

/** A product's base unit and the other units it can be bought in ("Dibeli per", feature 61). */
export const loadProductUnits = createServerFn()
  .validator((id: string) => id)
  .handler(async ({ data }): Promise<ProductUnits> => {
    const p = await load<{ unit: string | null; units?: BuyUnit[] }>(`/catalog/products/${enc(data)}`)
    return {
      unit: p.unit || 'pcs',
      units: (p.units ?? []).map((u) => ({ id: u.id, name: u.name, unitQty: u.unitQty })),
    }
  })

export const loadOrder = createServerFn()
  .validator((id: string) => id)
  .handler(({ data }) => load<Order>(`/purchasing/orders/${enc(data)}`))

/** The order plus the actor's open drawer (expected cash), for "Bayar pemasok"; null without an open shift. */
export const loadOrderPage = createServerFn()
  .validator((id: string) => id)
  .handler(async ({ data }) => {
    const [order, drawerCash] = await Promise.all([
      load<Order>(`/purchasing/orders/${enc(data)}`),
      // /shifts/current needs sales.create: without it the form simply shows no drawer figure.
      api('/shifts/current')
        .then(async (r) =>
          r.ok ? (((await r.json()) as { shift: { expectedCash: number } | null }).shift?.expectedCash ?? null) : null,
        )
        .catch(() => null),
    ])
    return { order, drawerCash }
  })

/** A refused payment or return: pos-api's text, its stable code and the figure that helps recover. */
export type MoneyResult<T> =
  | { ok: true; data: T }
  | {
      ok: false
      status: number
      error: string
      code?: string
      errors?: Record<string, string>
      remaining?: number
      drawerCash?: number
      available?: number
      refundDue?: number
      refunded?: number
    }

const num = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) ? v : undefined)

async function sendMoney<T>(path: string, body: unknown, key?: string): Promise<MoneyResult<T>> {
  const res = await api(path, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: key ? { 'idempotency-key': key } : {},
  }).catch((e: unknown) => {
    if (isRedirect(e)) throw e // session ended: go to sign-in
    return null
  })
  if (!res) return { ok: false, status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }
  if (res.ok) return { ok: true, data: (await res.json()) as T }
  const err = (await res.json().catch(() => ({}))) as Record<string, unknown>
  const safe = (res.status === 409 || res.status === 422) && typeof err.message === 'string'
  return {
    ok: false,
    status: res.status,
    error: safe ? (err.message as string) : (ERRORS[res.status] ?? 'Gagal menyimpan, coba lagi.'),
    code: typeof err.code === 'string' ? err.code : undefined,
    errors: safe && err.errors && typeof err.errors === 'object' ? (err.errors as Record<string, string>) : undefined,
    remaining: num(err.remaining),
    drawerCash: num(err.drawerCash),
    available: num(err.available),
    refundDue: num(err.refundDue),
    refunded: num(err.refunded),
  }
}

// `key` is made once per form attempt, so a double tap or a retry records one payment / one return.
export const payOrder = createServerFn({ method: 'POST' })
  .validator((d: { id: string; key: string; body: { amount: number; source: PaySource; note?: string } }) => d)
  .handler(({ data }) => sendMoney<Payment>(`/purchasing/orders/${enc(data.id)}/payments`, data.body, data.key))

export const voidPayment = createServerFn({ method: 'POST' })
  .validator((d: { id: string; paymentId: string; reason: string }) => d)
  .handler(({ data }) =>
    sendMoney<Payment>(`/purchasing/orders/${enc(data.id)}/payments/${enc(data.paymentId)}/void`, {
      reason: data.reason,
    }),
  )

export const returnGoods = createServerFn({ method: 'POST' })
  .validator(
    (d: { id: string; key: string; body: { reason: string; note?: string; lines: { lineId: string; qty: number }[] } }) => d,
  )
  .handler(({ data }) => sendMoney<Return>(`/purchasing/orders/${enc(data.id)}/returns`, data.body, data.key))

export const reverseReturn = createServerFn({ method: 'POST' })
  .validator((d: { id: string; returnId: string; reason: string }) => d)
  .handler(({ data }) =>
    sendMoney<Return>(`/purchasing/orders/${enc(data.id)}/returns/${enc(data.returnId)}/reverse`, {
      reason: data.reason,
    }),
  )

export const receiveRefund = createServerFn({ method: 'POST' })
  .validator((d: { id: string; key: string; body: { amount: number; destination: RefundDestination; note?: string } }) => d)
  .handler(({ data }) => sendMoney<Refund>(`/purchasing/orders/${enc(data.id)}/refunds`, data.body, data.key))

/** The same void from Kas laci, where the till cashier sees no purchase: the refund names its purchase. */
export const voidDrawerRefund = createServerFn({ method: 'POST' })
  .validator((d: { refundId: string; reason: string }) => d)
  .handler(({ data }) =>
    sendMoney<Refund>(`/purchasing/refunds/${enc(data.refundId)}/void`, { reason: data.reason }),
  )

export const voidRefund = createServerFn({ method: 'POST' })
  .validator((d: { id: string; refundId: string; reason: string }) => d)
  .handler(({ data }) =>
    sendMoney<Refund>(`/purchasing/orders/${enc(data.id)}/refunds/${enc(data.refundId)}/void`, {
      reason: data.reason,
    }),
  )

export const setDueDate = createServerFn({ method: 'POST' })
  .validator((d: { id: string; dueDate: string | null }) => d)
  .handler(({ data }) => mutate(`/purchasing/orders/${enc(data.id)}`, 'PATCH', { dueDate: data.dueDate }))

type OrderInput = {
  id?: string
  supplierId: string
  paymentMethod: string | null
  note: string | null
  dueDate: string | null
  lines: ReturnType<typeof lineBody>[]
}
export const updateOrder = createServerFn({ method: 'POST' })
  .validator((d: OrderInput & { id?: string }) => d)
  .handler(({ data: { id, ...body } }) => mutate(`/purchasing/orders/${enc(id ?? '')}`, 'PATCH', body))

export const createOrder = createServerFn({ method: 'POST' })
  .validator((d: OrderInput) => d)
  .handler(({ data }) => mutate('/purchasing/orders', 'POST', data))

export const orderAction = createServerFn({ method: 'POST' })
  .validator((d: { id: string; action: 'approve' | 'cancel' | 'delete' }) => d)
  .handler(({ data }) =>
    data.action === 'delete'
      ? mutate(`/purchasing/orders/${enc(data.id)}`, 'DELETE')
      : mutate(`/purchasing/orders/${enc(data.id)}/${data.action}`, 'POST'),
  )

export type OpnameSearch = PageSearch & { status?: 'draft' | 'approved'; from?: string; to?: string }

/** One page of stock counts, filtered by pos-api (design 71). */
export const loadOpnames = createServerFn()
  .validator((d: OpnameSearch) => d)
  .handler(async ({ data }) => {
    const q = new URLSearchParams(pageParams(data.page, data.perPage))
    if (data.status) q.set('status', data.status)
    if (data.from) q.set('from', data.from)
    if (data.to && (!data.from || data.to >= data.from)) q.set('to', data.to)
    return load<{ data: OpnameSummary[]; total: number; page: number; perPage: number }>(`/stock-opnames?${q}`)
  })

export const loadOpnameForm = createServerFn().handler(() => productsForForm())

export const loadOpname = createServerFn()
  .validator((id: string) => id)
  .handler(({ data }) => load<Opname>(`/stock-opnames/${enc(data)}`))

type OpnameInput = { note: string | null; lines: { productId: string; countedQty: number; reason: string | null }[] }
export const createOpname = createServerFn({ method: 'POST' })
  .validator((d: OpnameInput) => d)
  .handler(({ data }) => mutate('/stock-opnames', 'POST', data))

export const opnameAction = createServerFn({ method: 'POST' })
  .validator((d: { id: string; action: 'approve' | 'delete' }) => d)
  .handler(({ data }) =>
    data.action === 'delete'
      ? mutate(`/stock-opnames/${enc(data.id)}`, 'DELETE')
      : mutate(`/stock-opnames/${enc(data.id)}/approve`, 'POST'),
  )

/**
 * Feature 61 "Simpan pembelian": written, received and, with `payment`, paid in full at once. `key` is made once per
 * form, so a double tap or a retry saves one purchase and one payment.
 */
export const saveReceived = createServerFn({ method: 'POST' })
  .validator((d: { key: string; body: Record<string, unknown> }) => d)
  .handler(({ data }) => sendMoney<Order>('/purchasing/orders/received', data.body, data.key))
