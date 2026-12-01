import type { ErrorDescription } from '@/lib/describe-error'

// UMK-1966: what the cashier grid, the cart and the catalog say about stock. Only a hint for the cashier: pos-api
// still refuses a sale that exceeds on-hand, inside the sale's transaction.

export type StockState = 'untracked' | 'out' | 'low' | 'enough'

/** `stock` is on-hand for a tracked product (0 included) and null for service and non-stock products. */
export function stockState(stock: number | null | undefined, threshold: number): StockState {
  if (stock === null || stock === undefined) return 'untracked'
  if (stock <= 0) return 'out'
  return stock <= threshold ? 'low' : 'enough'
}

export const stockOverMessage = (stock: number) => `Stok hanya ${stock}. Kurangi jumlah atau perbarui stok dulu.`

export type StockLine = { name: string; stock: number | null | undefined; qty: number }

/** The cart lines asking for more than the stock on hand (untracked products have no limit). */
export function overStock<L extends StockLine>(lines: L[]): L[] {
  return lines.filter((l) => l.stock !== null && l.stock !== undefined && l.qty > Math.max(0, l.stock))
}

/** Counts for the catalog's "Menipis (n)" / "Habis (n)" chips come from pos-api; this is the label only. */
export const filterLabel = (name: string, n: number | undefined) => (n === undefined ? name : `${name} (${n})`)

/** UMK-2162: what a product needs for the till's stock hint. A recipe that deducts on sale sells from its ingredients. */
export type TillStock = {
  stock: number | null
  lowStockThreshold: number
  deductsIngredients?: boolean
  makeable?: number | null
  /** a7-02: its stock is cooked ahead from a recipe and recorded in Produksi. */
  madeInProduction?: boolean
}

/**
 * A product whose recipe deducts on sale has no stock of its own: its till stock is the portions its ingredients make
 * ("Bisa dibuat 12"), and none at all (sells freely) while no ingredient was ever stocked. Applied once where the till
 * loads products, so the grid, the cart's over-stock hint and the scan all read one figure.
 */
export function asTillProduct<P extends TillStock>(p: P): P {
  return p.deductsIngredients ? { ...p, stock: p.makeable ?? null } : p
}

export type StockLabel = { text: string; badge?: 'danger' | 'warning' | 'light' }

/** The grid's line under a product: design 66 says "Bahan kurang" (grey), never "Habis", for a recipe product. */
export function stockLabel(p: TillStock): StockLabel {
  const state = stockState(p.stock, p.lowStockThreshold)
  if (p.deductsIngredients) {
    if (state === 'untracked') return { text: 'Stok bahan belum diisi, tetap bisa dijual' }
    if (state === 'out') return { text: 'Bahan kurang', badge: 'light' }
    return state === 'low' ? { text: `Bisa dibuat ${p.stock}`, badge: 'warning' } : { text: `Bisa dibuat ${p.stock}` }
  }
  // a7-02: a cooked item with nothing recorded yet is not "bought out": it is made in Produksi.
  if (state === 'out') return p.madeInProduction ? { text: 'Belum ada stok jadi', badge: 'danger' } : { text: 'Habis', badge: 'danger' }
  if (state === 'low') return { text: `Sisa ${p.stock}`, badge: 'warning' }
  return { text: state === 'enough' ? `Stok ${p.stock}` : 'Tanpa stok' }
}

/** Why tapping an empty product added nothing. */
export const soldOutMessage = (p: { name: string; deductsIngredients?: boolean; madeInProduction?: boolean }) =>
  p.deductsIngredients
    ? `Bahan ${p.name} kurang. Tambah stok bahannya di Pembelian.`
    : p.madeInProduction
      ? `${p.name} belum ada stok jadi. Catat hasil masaknya di Produksi.`
      : `${p.name} habis. Perbarui stok di Pembelian atau Hitung stok.`

/** The cart's hint when a line asks for more than the stock, or more portions than the ingredients make. */
export const overStockMessage = (l: { stock: number | null | undefined; deductsIngredients?: boolean }) =>
  l.deductsIngredients
    ? `Bahan hanya cukup untuk ${l.stock ?? 0}. Kurangi jumlah atau tambah stok bahan dulu.`
    : stockOverMessage(l.stock ?? 0)

/** UMK-2162 (design 66): the error dialog of a recipe sale an ingredient cannot cover. */
export const INGREDIENT_SHORT_TITLE = 'Stok bahan tidak cukup'

/** "Telur tinggal 3 butir, penjualan ini butuh 4" stays as pos-api says it; the next step names the ingredient. */
export function ingredientShortTodo(ingredient: string | undefined): string {
  const name = ingredient?.trim().toLowerCase()
  return name ? `Tambah stok ${name} di Pembelian, atau jual sebagian.` : 'Tambah stok bahannya di Pembelian, atau jual sebagian.'
}

/** The dialog's text: only "Tutup" for a cashier; the owner also gets "Ke Pembelian" (its `retry`). */
export function ingredientShortDescription(what: string, ingredient: string | undefined, owner: boolean): ErrorDescription {
  return { what, todo: ingredientShortTodo(ingredient), code: 'INGREDIENT_SHORT', primary: owner ? 'retry' : 'none', closeLabel: 'Tutup' }
}
