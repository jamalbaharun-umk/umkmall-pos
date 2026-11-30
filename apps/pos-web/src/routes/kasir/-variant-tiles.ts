import type { Product } from './-api'

// UMK-2163 design 65: the till shows a product's sizes and colours as one tile; tapping it opens the picker.

export type Tile =
  | { kind: 'product'; key: string; product: Product }
  | {
      kind: 'group'
      key: string
      groupId: string
      name: string
      category: Product['category']
      variants: Product[]
      minPrice: number
      maxPrice: number
      /** Sum of the tracked variants' stock; null when none is tracked. */
      stock: number | null
    }

/** The grid's tiles in the list's order; a group sits where its first variant would. */
export function tilesOf(products: Product[]): Tile[] {
  const tiles: Tile[] = []
  const groups = new Map<string, Extract<Tile, { kind: 'group' }>>()
  for (const p of products) {
    if (!p.variantGroupId) {
      tiles.push({ kind: 'product', key: p.id, product: p })
      continue
    }
    let g = groups.get(p.variantGroupId)
    if (!g) {
      g = {
        kind: 'group',
        key: `g:${p.variantGroupId}`,
        groupId: p.variantGroupId,
        name: p.variantGroupName ?? p.name,
        category: p.category,
        variants: [],
        minPrice: p.sellingPrice,
        maxPrice: p.sellingPrice,
        stock: null,
      }
      groups.set(p.variantGroupId, g)
      tiles.push(g)
    }
    g.variants.push(p)
    g.minPrice = Math.min(g.minPrice, p.sellingPrice)
    g.maxPrice = Math.max(g.maxPrice, p.sellingPrice)
    if (p.stock !== null) g.stock = (g.stock ?? 0) + p.stock
  }
  return tiles
}

/** A search matches every word somewhere in the name or SKU, so "kaos hitam" finds "Kaos Polos Hitam S". */
export function matchesWords(p: Pick<Product, 'name' | 'sku'>, q: string): boolean {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hay = `${p.name} ${p.sku}`.toLowerCase()
  return words.every((w) => hay.includes(w))
}
