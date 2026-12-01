// Pure helpers of the line pickers (purchase, stock opname): which products a search asks for and which
// options the list shows. The search itself is pos-api's `GET /catalog/products?q=` (name, SKU or barcode).

export type PickerProduct = {
  id: string
  name: string
  sku: string
  costPrice: number
  /** UMK-2162: its recipe deducts the ingredients on sale, so stock bought for the product itself is never sold. */
  deductsIngredients?: boolean
  /** R9 a6-01: made without starting stock (`non_stock`). A purchase may buy it; receiving it starts its stock counting. */
  untracked?: boolean
}
export type PickerOption = { value: string; label: string; hint: string }

/** Rows per search. A store of 500+ products is paged by the search term, never loaded whole. */
export const PICKER_PAGE_SIZE = 20
export const PICKER_DEBOUNCE_MS = 250

/** The search term as pos-api receives it: trimmed, at most 100 characters (its `q` limit). */
export const normalizeQuery = (raw: string): string => raw.trim().slice(0, 100)

/**
 * Which products a picker lists: `stock` = stock-tracked products and ingredients (stock opname); `purchase` = those plus
 * products made without stock (R9 a6-01), so a new product can be bought.
 */
export type PickerUse = 'stock' | 'purchase'

/** pos-api path for one page of the products a picker lists, matching `raw` (empty: the first page). */
export function searchPath(raw: string, use: PickerUse = 'stock'): string {
  const q = normalizeQuery(raw)
  const params = new URLSearchParams({
    use,
    perPage: String(PICKER_PAGE_SIZE),
  })
  if (q) params.set('q', q)
  return `/catalog/products?${params.toString()}`
}

/**
 * The options for one picker: the search results, plus the picked product when the results no longer hold it
 * (the owner searched for something else after picking), so the trigger keeps showing its name.
 */
export function pickerOptions(results: readonly PickerProduct[], picked: PickerProduct | undefined): PickerOption[] {
  const rows = picked && !results.some((p) => p.id === picked.id) ? [picked, ...results] : results
  return rows.map((p) => ({ value: p.id, label: p.name, hint: p.untracked ? `${p.sku} · Belum memakai stok` : p.sku }))
}

/** Remember every product a search returned, so a pick can read its cost later. Returns a new map. */
export function remember(known: ReadonlyMap<string, PickerProduct>, seen: readonly PickerProduct[]) {
  const next = new Map(known)
  for (const p of seen) next.set(p.id, p)
  return next
}

/** Keeps only the newest of overlapping requests: `next()` numbers a request, `isLatest(n)` says whether it still counts. */
export function latestOnly() {
  let n = 0
  return { next: () => ++n, isLatest: (x: number) => x === n }
}

/**
 * UMK-2162: under a purchase line for a product that sells from its recipe's ingredients. Its stock comes from the
 * ingredients, so pos-api refuses to receive stock for it (422 PRODUCT_DEDUCTS_INGREDIENTS): the line must go, or the
 * recipe's switch must be turned off. Never worded as if the purchase would go through.
 */
export const RECIPE_STOCK_WARNING =
  'Stok produk ini berasal dari bahan resepnya, jadi pembelian produk ini akan ditolak saat barang diterima. Hapus baris ini dan beli bahannya, atau matikan "Kurangi stok bahan setiap terjual" di resep.'

/** The ids of picked products that sell from their recipe, after one more pick (a new Set; the old one is kept). */
export function trackRecipeSold(ids: ReadonlySet<string>, picked: Pick<PickerProduct, 'id' | 'deductsIngredients'>): Set<string> {
  const next = new Set(ids)
  if (picked.deductsIngredients) next.add(picked.id)
  else next.delete(picked.id)
  return next
}

/** R9 a6-01: under a purchase line for a product made without stock. Said before saving, so the change is no surprise. */
export const UNTRACKED_PURCHASE_NOTE =
  'Produk ini belum memakai stok. Saat barangnya diterima, stoknya mulai dihitung dari jumlah yang dibeli.'

/** The ids of picked products made without stock, after one more pick (a new Set; the old one is kept). */
export function trackUntracked(ids: ReadonlySet<string>, picked: Pick<PickerProduct, 'id' | 'untracked'>): Set<string> {
  const next = new Set(ids)
  if (picked.untracked) next.add(picked.id)
  else next.delete(picked.id)
  return next
}
