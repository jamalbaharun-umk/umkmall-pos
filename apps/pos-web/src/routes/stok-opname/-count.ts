import type { OpnameLine } from '../pembelian/-validate'

// a6-08: a stock count filled from a category (or every stocked product) with blank counts, a scan that finds the line,
// and blank lines skipped on save: a product nobody counted keeps its stock.

export type CountProduct = { id: string; name: string; sku: string; stock: number | null; unit: string }

export const blankLine = (productId = ''): OpnameLine => ({ productId, countedQty: '', reason: '' })

/** The list with every product not on it yet appended as a blank line; the empty starter line is replaced. */
export function fillLines(lines: readonly OpnameLine[], products: readonly CountProduct[]): OpnameLine[] {
  const kept = lines.filter((l) => l.productId || l.countedQty.trim() || l.reason.trim())
  const have = new Set(kept.map((l) => l.productId))
  const added = products.filter((p) => !have.has(p.id)).map((p) => blankLine(p.id))
  return [...kept, ...added]
}

/** What is saved: lines with a product and a count. A product left blank was not counted and is skipped. */
export const countedLines = (lines: readonly OpnameLine[]): OpnameLine[] =>
  lines.filter((l) => !(l.productId && l.countedQty.trim() === '' && !l.reason.trim()))

/** How many listed products are still blank ("12 produk belum dihitung, dilewati saat disimpan"). */
export const skippedCount = (lines: readonly OpnameLine[]): number => lines.length - countedLines(lines).length

/** The line a scanned or typed product is on, or -1. */
export const lineOf = (lines: readonly OpnameLine[], productId: string): number =>
  lines.findIndex((l) => l.productId === productId)

/** "Di sistem: 12 PCS" under a count, so the counter sees what the POS believes. */
export const systemText = (p: CountProduct | undefined): string | null =>
  p && p.stock !== null ? `Di sistem: ${p.stock.toLocaleString('id-ID')} ${p.unit}`.trim() : null
