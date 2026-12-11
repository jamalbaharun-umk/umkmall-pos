import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import type { PageSearch } from '@/lib/paging'
import { pageParams, perPageFor } from '@/lib/paging.server'
import { api } from '@/lib/api.server'
import { refusalOf } from '@/lib/refusal'
import { barcodePath, exactMatch } from '@/lib/barcode-scan'
import type { SaveWarning, TierInput, UnitInput } from './products/-helpers'
import type { VariantBody } from './products/-variants'
import type { BatchResult } from './products/-storefront'

// Server functions for the catalog screens: every call goes server-side through the session client,
// so the browser never holds the POS token. Mutations return { error } instead of throwing, for forms.

export type Category = { id: string; name: string }
// UMK-2125: `ingredient` is bought and stocked like `product`, never sold (pos-api refuses it at the till).
export type ProductType = 'product' | 'service' | 'non_stock' | 'ingredient' | 'bundle'
/** The types that keep stock (pos-api's STOCKED_TYPES). */
export const isStockedType = (type: ProductType) => type === 'product' || type === 'ingredient'
export type Product = {
  id: string
  name: string
  sku: string
  unit: string
  /** Absent for actors without catalog.manage, reports.view or purchasing.manage (pos-api hides it). */
  costPrice?: number
  sellingPrice: number
  /** UMK-2385 design 76: the base unit's price on an ojol order; null sells at the normal price. */
  ojolPrice?: number | null
  type: ProductType
  isActive: boolean
  /** V3-13: the owner's "Tampilkan di Etalase" (shown only while eligible, `-storefront.ts`). */
  storefront: boolean
  lowStockThreshold: number
  /** List responses only: on-hand for a tracked product, null for service and non-stock. */
  stock?: number | null
  categoryId: string
  category: Category
  barcodes: string[]
  images?: { id: string }[]
  // UMK-1985: other units (smallest pack first) and wholesale tiers per base unit (lowest quantity first).
  units: (UnitInput & { id: string })[]
  priceTiers: TierInput[]
  // UMK-2163: set on a variant (a size and/or colour of the group named `variantGroupName`).
  variantGroupId?: string | null
  variantGroupName?: string | null
  variantSize?: string | null
  variantColor?: string | null
}
export type ProductPage = {
  data: Product[]
  page: number
  perPage: number
  total: number
  stockCounts: { low: number; out: number; expiring?: number }
  // UMK-2130: products whose cost is 0; absent for actors who may not see costs.
  costMissingCount?: number
}
export type Movement = {
  id: string
  delta: number
  reason: string
  createdAt: string
  /** a6-07: a write-off's reason and note ("Kedaluwarsa: jamur"); null otherwise. */
  detail?: string | null
}
export type Batch = {
  id: string
  qtyInitial: number
  qtyRemaining: number
  /** Absent for an actor who may not see costs (pos-api hides it like the catalog's costPrice). */
  unitCost?: number
  source: string
  receivedAt: string
  /** F6-03: the store calendar day the batch expires, and the days left (negative = past); null without a date. */
  expiresAt: string | null
  daysLeft: number | null
}
export type ProductStock = { tracked: boolean; onHand: number | null; batches: Batch[] }
export type ProductInput = {
  categoryId: string
  name: string
  sku: string
  unit: string
  costPrice: number
  sellingPrice: number
  /** UMK-2385: sent only while the form shows "Harga ojol"; null clears it. */
  ojolPrice?: number | null
  type: ProductType
  /** Left out on an edit that did not change it (g70-07). */
  isActive?: boolean
  /** V3-13: left out while the product cannot be shown, so a locked switch keeps the stored choice. */
  storefront?: boolean
  lowStockThreshold: number
  barcodes: string[]
  // Each list replaces the stored one.
  units: UnitInput[]
  priceTiers: TierInput[]
}
type Result = { error?: string; errors?: Record<string, string>; status?: number; id?: string; warnings?: SaveWarning[] }

async function errorOf(res: Response): Promise<string> {
  return (await refusalOf(res)).error
}

async function read<T>(path: string): Promise<T> {
  const res = await api(path)
  if (!res.ok) throw new Error(await errorOf(res))
  return (await res.json()) as T
}

async function write(path: string, method: string, body?: unknown): Promise<Result> {
  const res = await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
  if (!res.ok) return refusalOf(res)
  const json = (await res.json().catch(() => null)) as { id?: string; warnings?: SaveWarning[] } | null
  return { id: json?.id, warnings: Array.isArray(json?.warnings) ? json.warnings : undefined }
}

/** What a category picker starts with (design 71 rule 6): the first 20 by name, how many there are, "Umum" if it
 * exists (the product form's default), and the category the screen already names. */
export type CategoryChoices = { first: Category[]; total: number; umum: Category | null; selected: Category | null }

export const loadCategoryChoices = createServerFn({ method: 'GET' })
  .validator((d: { selected?: string } | undefined) => d ?? {})
  .handler(async ({ data }): Promise<CategoryChoices> => {
    const [page, umum, selected] = await Promise.all([
      read<{ data: Category[]; total: number }>('/catalog/categories?page=1&perPage=20'),
      read<{ data: Category[] }>('/catalog/categories?page=1&perPage=20&q=Umum'),
      data.selected ? read<Category>(`/catalog/categories/${encodeURIComponent(data.selected)}`).catch(() => null) : null,
    ])
    return {
      first: page.data,
      total: page.total,
      umum: umum.data.find((c) => c.name.toLowerCase() === 'umum') ?? null,
      selected,
    }
  })

/** One category's name by id (a picker's value restored from a saved draft); null when it is gone. */
export const loadCategory = createServerFn({ method: 'GET' })
  .validator((id: string) => id)
  .handler(({ data }) => read<Category>(`/catalog/categories/${encodeURIComponent(data)}`).catch(() => null))

/** A category picker's search: the first 20 names that match. */
export const searchCategories = createServerFn({ method: 'GET' })
  .validator((q: string) => q)
  .handler(async ({ data }) =>
    (await read<{ data: Category[] }>(`/catalog/categories?page=1&perPage=20&q=${encodeURIComponent(data)}`)).data,
  )

/** One page of the Kategori screen (design 71); `q` matches the name on the server. */
export const loadCategoryPage = createServerFn({ method: 'GET' })
  .validator((d: PageSearch & { q?: string }) => d)
  .handler(async ({ data }) => {
    const qs = new URLSearchParams(pageParams(data.page, data.perPage))
    if (data.q) qs.set('q', data.q)
    return read<{ data: Category[]; total: number; page: number; perPage: number }>(`/catalog/categories?${qs}`)
  })

export const saveCategory = createServerFn({ method: 'POST' })
  .validator((d: { id?: string; name: string }) => d)
  .handler(({ data }) =>
    data.id
      ? write(`/catalog/categories/${encodeURIComponent(data.id)}`, 'PATCH', { name: data.name })
      : write('/catalog/categories', 'POST', { name: data.name }),
  )

export const deleteCategory = createServerFn({ method: 'POST' })
  .validator((id: string) => id)
  .handler(({ data }) => write(`/catalog/categories/${encodeURIComponent(data)}`, 'DELETE'))

export type ProductSort = 'name' | 'stock' | 'price'
export type ProductSearch = {
  q?: string
  categoryId?: string
  stock?: 'low' | 'out' | 'expiring'
  cost?: 'missing'
  /** V3-13: "Siap tampil" only. */
  storefront?: 'ready'
  /** a6-04: newest first when absent. */
  sort?: ProductSort
  /** a6-04: rows per page, PER_PAGE when absent. */
  perPage?: number
  page?: number
}

export const PER_PAGE = 25
/** Design 71 (V3g-03): a phone starts at 10 rows, a wider screen at 25. */
export const PAGE_SIZES = [10, 25, 50, 100] as const

/** A product page; each row carries its on-hand (Lakasir's "stocks" column), the page the Menipis/Habis counts. */
export const listProducts = createServerFn({ method: 'GET' })
  .validator((d: ProductSearch) => d)
  .handler(async ({ data }) => {
    const qs = new URLSearchParams()
    if (data.q) qs.set('q', data.q)
    if (data.categoryId) qs.set('categoryId', data.categoryId)
    if (data.stock) qs.set('stock', data.stock)
    if (data.cost) qs.set('cost', data.cost)
    if (data.storefront) qs.set('storefront', data.storefront)
    if (data.sort) qs.set('sort', data.sort)
    qs.set('page', String(data.page ?? 1))
    qs.set('perPage', String(perPageFor(data.perPage, PAGE_SIZES, PER_PAGE)))
    return read<ProductPage>(`/catalog/products?${qs}`)
  })

/** UMK-1986: the product of this store that already holds `data` as a barcode (name only), or null. Tenant from the session. */
export const findBarcodeHolder = createServerFn({ method: 'GET' })
  .validator((code: string) => code)
  .handler(async ({ data }): Promise<{ id: string; name: string } | null> => {
    const page = await read<ProductPage>(barcodePath(data, 'all'))
    const hit = exactMatch(page.data, data)
    return hit ? { id: hit.id, name: hit.name } : null
  })

/**
 * The id of the product's recipe, for the "Resep" and "Produksi" shortcuts on its page: null when it has none, or
 * when this actor may not read recipes (a refusal is not an error of the product page).
 */
async function recipeIdOf(productId: string): Promise<string | null> {
  try {
    const page = await read<{ data: { id: string; product: { id: string } }[] }>('/recipes')
    return page.data.find((r) => r.product.id === productId)?.id ?? null
  } catch {
    return null
  }
}

export type MovementPage = { data: Movement[]; total: number; page: number; perPage: number }

export const getProductDetail = createServerFn({ method: 'GET' })
  .validator((d: { id: string } & PageSearch) => d)
  .handler(async ({ data }) => {
    const id = encodeURIComponent(data.id)
    const [product, stock, movements, recipeId] = await Promise.all([
      read<Product>(`/catalog/products/${id}`),
      read<ProductStock>(`/stock/products/${id}`),
      read<MovementPage>(`/stock/products/${id}/movements?${pageParams(data.page, data.perPage)}`),
      recipeIdOf(data.id),
    ])
    return { product, stock, movements, recipeId }
  })

export type WriteOffReason = 'damaged' | 'lost' | 'expired' | 'own_use'
/**
 * a6-07 "Kurangi stok". `key` is made once per dialog, so a double tap or a retry takes the units once.
 */
export const writeOffStock = createServerFn({ method: 'POST' })
  .validator((d: { productId: string; key: string; qty: number; reason: WriteOffReason; note?: string }) => d)
  .handler(async ({ data }): Promise<Result & { onHand?: number }> => {
    const res = await api(`/stock/products/${encodeURIComponent(data.productId)}/write-offs`, {
      method: 'POST',
      headers: { 'idempotency-key': data.key },
      body: JSON.stringify({ qty: data.qty, reason: data.reason, ...(data.note ? { note: data.note } : {}) }),
    }).catch((e: unknown) => {
      if (isRedirect(e)) throw e
      return null
    })
    if (!res) return { status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }
    if (!res.ok) return refusalOf(res)
    const json = (await res.json().catch(() => null)) as { id?: string; onHand?: number } | null
    return { id: json?.id, onHand: json?.onHand }
  })

/** Lakasir's "Stock" field on create: recorded as the product's opening stock (once, at its cost price). */
export const recordOpeningStock = createServerFn({ method: 'POST' })
  .validator((d: { productId: string; qty: number }) => d)
  .handler(({ data }) => write('/stock/opening', 'POST', data))

export const uploadImage = createServerFn({ method: 'POST' })
  .validator((d: FormData) => d)
  .handler(async ({ data }): Promise<Result> => {
    const id = data.get('productId')
    const file = data.get('file')
    if (typeof id !== 'string' || !(file instanceof File)) return { error: 'Gambar tidak valid.' }
    const body = new FormData()
    body.set('file', file)
    const res = await api(`/catalog/products/${encodeURIComponent(id)}/images`, { method: 'POST', body })
    return res.ok ? {} : refusalOf(res)
  })

export const deleteImage = createServerFn({ method: 'POST' })
  .validator((d: { productId: string; imageId: string }) => d)
  .handler(({ data }) =>
    write(`/catalog/products/${encodeURIComponent(data.productId)}/images/${encodeURIComponent(data.imageId)}`, 'DELETE'),
  )

export const getProduct = createServerFn({ method: 'GET' })
  .validator((id: string) => id)
  .handler(({ data }) => read<Product>(`/catalog/products/${encodeURIComponent(data)}`))

export const saveProduct = createServerFn({ method: 'POST' })
  .validator((d: { id?: string; input: ProductInput }) => d)
  .handler(({ data }) => {
    const { sku, ...rest } = data.input
    if (data.id) return write(`/catalog/products/${encodeURIComponent(data.id)}`, 'PATCH', sku ? data.input : rest)
    // UMK-2176: no category chosen → pos-api puts it in "Umum".
    const { categoryId, ...noCategory } = data.input
    return write('/catalog/products', 'POST', categoryId ? data.input : noCategory)
  })

export const deleteProduct = createServerFn({ method: 'POST' })
  .validator((id: string) => id)
  .handler(({ data }) => write(`/catalog/products/${encodeURIComponent(data)}`, 'DELETE'))

export { rupiah } from '../../lib/rupiah'

// UMK-2129: product import from CSV. The screen reads the file; pos-api parses and checks it.
export type ImportPreviewRow = {
  row: number
  name: string
  sellingPrice: number | null
  costPrice: number | null
  sku: string | null
  category: string | null
  unit: string | null
  barcode: string | null
  stock: number | null
  size?: string | null
  color?: string | null
  /** a6-16: one bigger unit, one wholesale tier and the opening stock's expiry, when the file has them. */
  pack?: { name: string; unitQty: number; price: number } | null
  tier?: { minQty: number; price: number } | null
  expiresAt?: string | null
  status: 'ok' | 'error'
  errors: string[]
}
export type ImportColumns = { read: { header: string; field: string }[]; ignored: string[] }
export type ImportPreview = { columns: ImportColumns; rows: ImportPreviewRow[]; total: number; okCount: number; errorCount: number }
export type ImportResult = {
  created: number
  // `saved`: the product was made but its opening stock was not recorded (the row is in `created` too).
  failed: { row: number; name: string; errors: string[]; saved?: true }[]
  total: number
}
export type ImportAnswer<T> = { ok: true; data: T } | { ok: false; error: string; status?: number; code?: string }

async function importCall<T>(path: string, csv: string): Promise<ImportAnswer<T>> {
  const res = await api(path, { method: 'POST', body: JSON.stringify({ csv }) }).catch((e: unknown) => {
    if (isRedirect(e)) throw e // the session ended: follow the sign-in redirect
    return null
  })
  if (!res) return { ok: false, status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }
  if (!res.ok) {
    const body = (await res
      .clone()
      .json()
      .catch(() => null)) as { code?: unknown } | null
    const refusal = await refusalOf(res)
    return { ok: false, ...refusal, code: typeof body?.code === 'string' ? body.code : undefined }
  }
  return { ok: true, data: (await res.json()) as T }
}

export const previewImport = createServerFn({ method: 'POST' })
  .validator((csv: string) => csv)
  .handler(({ data }) => importCall<ImportPreview>('/catalog/products/import/preview', data))

export const runImport = createServerFn({ method: 'POST' })
  .validator((csv: string) => csv)
  .handler(({ data }) => importCall<ImportResult>('/catalog/products/import', data))

// UMK-2163 design 65: a product sold in sizes and colours; each combination is a product of its own in pos-api.
export type VariantRow = {
  productId: string
  name: string
  sku: string
  size: string | null
  color: string | null
  sellingPrice: number
  isActive: boolean
  /** null for a service or non-stock product. */
  stock: number | null
}
export type VariantGroup = {
  id: string
  name: string
  sizes: string[]
  colors: string[]
  categoryId: string
  categoryName: string
  unit: string
  type: ProductType
  variants: VariantRow[]
}

async function variantCall<T>(path: string, method: string, body?: unknown): Promise<ImportAnswer<T>> {
  const res = await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) }).catch((e: unknown) => {
    if (isRedirect(e)) throw e
    return null
  })
  if (!res) return { ok: false, status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }
  if (!res.ok) return { ok: false, ...(await refusalOf(res)) }
  return { ok: true, data: (await res.json()) as T }
}

export const getVariantGroup = createServerFn({ method: 'GET' })
  .validator((id: string) => id)
  .handler(({ data }) => read<VariantGroup>(`/catalog/variant-groups/${encodeURIComponent(data)}`))

export const createVariantGroup = createServerFn({ method: 'POST' })
  .validator((d: VariantBody) => d)
  .handler(({ data }) => variantCall<VariantGroup>('/catalog/variant-groups', 'POST', data))

export const addVariants = createServerFn({ method: 'POST' })
  .validator((d: { groupId: string; body: Omit<VariantBody, 'id' | 'categoryId' | 'name' | 'costPrice'> }) => d)
  .handler(({ data }) =>
    variantCall<VariantGroup>(`/catalog/variant-groups/${encodeURIComponent(data.groupId)}/variants`, 'POST', data.body),
  )

export const updateVariant = createServerFn({ method: 'POST' })
  .validator((d: { groupId: string; productId: string; sellingPrice?: number; stock?: number }) => d)
  .handler(({ data }) => {
    const { groupId, productId, ...body } = data
    return variantCall<VariantGroup>(
      `/catalog/variant-groups/${encodeURIComponent(groupId)}/variants/${encodeURIComponent(productId)}`,
      'PATCH',
      body,
    )
  })

/** V3-13 (design 70): "Tampilkan" or "Sembunyikan" for the chosen products; pos-api says what it left out and why. */
export const setStorefront = createServerFn({ method: 'POST' })
  .validator((d: { productIds: string[]; show: boolean }) => d)
  .handler(async ({ data }): Promise<{ ok: true; result: BatchResult } | ({ ok: false } & Result)> => {
    const res = await api('/storefront/products', { method: 'PUT', body: JSON.stringify(data) })
    if (!res.ok) return { ok: false, ...(await refusalOf(res)) }
    return { ok: true, result: (await res.json()) as BatchResult }
  })
