import { describe, expect, it } from 'vitest'
import type { Product } from './-api'
import { matchesWords, tilesOf } from './-variant-tiles'

const p = (id: string, extra: Partial<Product> = {}): Product => ({
  id,
  name: id,
  sku: id.toUpperCase(),
  unit: 'PCS',
  sellingPrice: 10_000,
  units: [],
  type: 'product',
  isActive: true,
  stock: 5,
  lowStockThreshold: 2,
  category: { id: 'c', name: 'Pakaian' },
  ...extra,
})

describe('variant tiles at the till', () => {
  it('folds a group into one tile at its first variant, with the price range and the stock summed', () => {
    const tiles = tilesOf([
      p('teh'),
      p('kaos-s', { variantGroupId: 'g', variantGroupName: 'Kaos Polos', sellingPrice: 65_000, stock: 10 }),
      p('kopi'),
      p('kaos-xl', { variantGroupId: 'g', variantGroupName: 'Kaos Polos', sellingPrice: 75_000, stock: 0 }),
    ])
    expect(tiles.map((t) => t.key)).toEqual(['teh', 'g:g', 'kopi'])
    expect(tiles[1]).toMatchObject({ name: 'Kaos Polos', minPrice: 65_000, maxPrice: 75_000, stock: 10 })
  })

  it('finds a variant by words in any order', () => {
    expect(matchesWords({ name: 'Kaos Polos Hitam S', sku: 'PAK-KAO-0001' }, 'kaos hitam')).toBe(true)
    expect(matchesWords({ name: 'Kaos Polos Hitam S', sku: 'PAK-KAO-0001' }, 'hitam kaos')).toBe(true)
    expect(matchesWords({ name: 'Kaos Polos Putih S', sku: 'PAK-KAO-0002' }, 'kaos hitam')).toBe(false)
  })
})
