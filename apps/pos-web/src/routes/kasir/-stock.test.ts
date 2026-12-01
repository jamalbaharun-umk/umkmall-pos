import { describe, expect, it } from 'vitest'
import {
  asTillProduct,
  filterLabel,
  ingredientShortDescription,
  ingredientShortTodo,
  overStock,
  overStockMessage,
  soldOutMessage,
  stockLabel,
  stockOverMessage,
  stockState,
} from './-stock'

describe('stockState', () => {
  it('untracked products have no stock to show', () => {
    expect(stockState(null, 5)).toBe('untracked')
    expect(stockState(undefined, 5)).toBe('untracked')
  })
  it('zero is out, at or below the threshold is low, above is enough', () => {
    expect(stockState(0, 5)).toBe('out')
    expect(stockState(0, 0)).toBe('out')
    expect(stockState(1, 5)).toBe('low')
    expect(stockState(5, 5)).toBe('low')
    expect(stockState(6, 5)).toBe('enough')
    expect(stockState(1, 0)).toBe('enough')
  })
  it('a negative on-hand reads as out', () => {
    expect(stockState(-2, 5)).toBe('out')
  })
})

describe('overStock', () => {
  const line = (stock: number | null, qty: number) => ({ name: 'x', stock, qty })
  it('flags a line above the stock, not one at the stock', () => {
    expect(overStock([line(3, 4)])).toHaveLength(1)
    expect(overStock([line(3, 3)])).toHaveLength(0)
    expect(overStock([line(0, 1)])).toHaveLength(1)
  })
  it('never flags an untracked product', () => {
    expect(overStock([line(null, 99_999)])).toHaveLength(0)
  })
  it('keeps only the offending lines', () => {
    const lines = [line(10, 2), line(3, 4), line(null, 1)]
    expect(overStock(lines)).toEqual([lines[1]])
  })
})

describe('copy', () => {
  it('uses the approved message', () => {
    expect(stockOverMessage(3)).toBe('Stok hanya 3. Kurangi jumlah atau perbarui stok dulu.')
  })
  it('puts the count in the filter label only when known', () => {
    expect(filterLabel('Menipis', 2)).toBe('Menipis (2)')
    expect(filterLabel('Semua', undefined)).toBe('Semua')
  })
})

describe('recipe products that deduct on sale (UMK-2162)', () => {
  const recipe = (makeable: number | null) => ({ stock: 0, lowStockThreshold: 5, deductsIngredients: true, makeable })

  it('take the portions the ingredients make as their till stock', () => {
    expect(asTillProduct(recipe(12)).stock).toBe(12)
    expect(asTillProduct(recipe(null)).stock).toBeNull()
    const own = { stock: 7, lowStockThreshold: 5 }
    expect(asTillProduct(own)).toBe(own)
  })

  it('say "Bisa dibuat", grey "Bahan kurang" (never "Habis"), or that they sell without stock yet', () => {
    expect(stockLabel(asTillProduct(recipe(12)))).toEqual({ text: 'Bisa dibuat 12' })
    expect(stockLabel(asTillProduct(recipe(3)))).toEqual({ text: 'Bisa dibuat 3', badge: 'warning' })
    expect(stockLabel(asTillProduct(recipe(0)))).toEqual({ text: 'Bahan kurang', badge: 'light' })
  })

  it('a7-02: an empty item cooked in Produksi points there, not to Pembelian', () => {
    const cooked = { name: 'Rendang', stock: 0, lowStockThreshold: 2, madeInProduction: true }
    expect(stockLabel(cooked)).toEqual({ text: 'Belum ada stok jadi', badge: 'danger' })
    expect(soldOutMessage(cooked)).toMatch(/Produksi/)
    expect(soldOutMessage(cooked)).not.toMatch(/Pembelian/)
    expect(stockLabel({ ...cooked, stock: 5 })).toEqual({ text: 'Stok 5' })
    expect(stockLabel(asTillProduct(recipe(null)))).toEqual({ text: 'Stok bahan belum diisi, tetap bisa dijual' })
  })

  it('keep the old labels for a product with its own stock', () => {
    expect(stockLabel({ stock: 0, lowStockThreshold: 5 })).toEqual({ text: 'Habis', badge: 'danger' })
    expect(stockLabel({ stock: 2, lowStockThreshold: 5 })).toEqual({ text: 'Sisa 2', badge: 'warning' })
    expect(stockLabel({ stock: 20, lowStockThreshold: 5 })).toEqual({ text: 'Stok 20' })
    expect(stockLabel({ stock: null, lowStockThreshold: 5 })).toEqual({ text: 'Tanpa stok' })
  })

  it('explain an empty tap and an over-full cart in terms of ingredients', () => {
    expect(soldOutMessage({ name: 'Nasi telur', deductsIngredients: true })).toBe('Bahan Nasi telur kurang. Tambah stok bahannya di Pembelian.')
    expect(soldOutMessage({ name: 'Teh' })).toContain('Teh habis')
    expect(overStockMessage({ stock: 2, deductsIngredients: true })).toBe('Bahan hanya cukup untuk 2. Kurangi jumlah atau tambah stok bahan dulu.')
    expect(overStockMessage({ stock: 2 })).toBe(stockOverMessage(2))
  })

  it('names the ingredient in the next step, and offers "Ke Pembelian" to the owner only', () => {
    expect(ingredientShortTodo('Telur')).toBe('Tambah stok telur di Pembelian, atau jual sebagian.')
    expect(ingredientShortTodo(undefined)).toBe('Tambah stok bahannya di Pembelian, atau jual sebagian.')
    const what = 'Telur tinggal 3 butir, penjualan ini butuh 4 butir'
    expect(ingredientShortDescription(what, 'Telur', true)).toMatchObject({ what, primary: 'retry', closeLabel: 'Tutup' })
    expect(ingredientShortDescription(what, 'Telur', false)).toMatchObject({ primary: 'none', closeLabel: 'Tutup' })
  })
})
