import { describe, expect, it } from 'vitest'
import {
  RECIPE_STOCK_WARNING,
  trackRecipeSold,
  trackUntracked,
  UNTRACKED_PURCHASE_NOTE,
  latestOnly,
  normalizeQuery,
  PICKER_PAGE_SIZE,
  pickerOptions,
  remember,
  searchPath,
  type PickerProduct,
} from './product-search'

const p = (id: string, name = id, sku = `SKU-${id}`): PickerProduct => ({
  id,
  name,
  sku,
  costPrice: 1000,
})

describe('searchPath', () => {
  it('asks for one page of stock-tracked products, with no q when empty', () => {
    expect(searchPath('')).toBe(`/catalog/products?use=stock&perPage=${PICKER_PAGE_SIZE}`)
    expect(searchPath('   ')).toBe(`/catalog/products?use=stock&perPage=${PICKER_PAGE_SIZE}`)
  })
  it('encodes the term (name, SKU or barcode) and trims it', () => {
    expect(searchPath('  es teh & gula ')).toContain('q=es+teh+%26+gula')
  })
  it('caps the term at pos-api limit of 100', () => {
    expect(normalizeQuery('a'.repeat(150))).toHaveLength(100)
  })
})

describe('pickerOptions', () => {
  it('shows name with the SKU as hint', () => {
    expect(pickerOptions([p('1', 'Es Teh', 'ET-1')], undefined)).toEqual([
      { value: '1', label: 'Es Teh', hint: 'ET-1' },
    ])
  })
  it('keeps the picked product first when the results no longer hold it', () => {
    expect(pickerOptions([p('2')], p('1')).map((o) => o.value)).toEqual(['1', '2'])
  })
  it('does not duplicate a picked product the results hold', () => {
    expect(pickerOptions([p('1'), p('2')], p('1')).map((o) => o.value)).toEqual(['1', '2'])
  })
})

describe('remember', () => {
  it('adds products without mutating the old map and refreshes a known one', () => {
    const a = remember(new Map(), [p('1')])
    const b = remember(a, [{ ...p('1'), costPrice: 2000 }, p('2')])
    expect(a.size).toBe(1)
    expect(b.get('1')?.costPrice).toBe(2000)
    expect(b.size).toBe(2)
  })
})

describe('latestOnly', () => {
  it('counts only the newest request', () => {
    const l = latestOnly()
    const first = l.next()
    const second = l.next()
    expect(l.isLatest(first)).toBe(false)
    expect(l.isLatest(second)).toBe(true)
  })
})

describe('trackRecipeSold (UMK-2162)', () => {
  it('remembers a picked product that sells from its recipe, and forgets it when the line takes another product', () => {
    const start = new Set<string>()
    const one = trackRecipeSold(start, { id: 'nasi', deductsIngredients: true })
    expect([...one]).toEqual(['nasi'])
    expect(start.size).toBe(0)
    expect([...trackRecipeSold(one, { id: 'nasi', deductsIngredients: false })]).toEqual([])
    expect([...trackRecipeSold(one, { id: 'teh' })]).toEqual(['nasi'])
  })
})

describe('RECIPE_STOCK_WARNING', () => {
  it('says the purchase is refused and how to avoid it, never that it will work', () => {
    expect(RECIPE_STOCK_WARNING).toContain('akan ditolak')
    expect(RECIPE_STOCK_WARNING).toContain('Hapus baris ini')
    expect(RECIPE_STOCK_WARNING).toContain('"Kurangi stok bahan setiap terjual"')
    expect(RECIPE_STOCK_WARNING).not.toMatch(/tidak terpakai|tetap bisa/)
  })
})

describe('products made without stock in a purchase (R9 a6-01)', () => {
  it('the purchase picker asks for them, the stock opname picker does not', () => {
    expect(searchPath('', 'purchase')).toBe(`/catalog/products?use=purchase&perPage=${PICKER_PAGE_SIZE}`)
    expect(searchPath('')).toContain('use=stock')
  })

  it('marks them in the list and tracks the picked ones', () => {
    const minyak = { ...p('m', 'Minyak Goreng 2L', 'MG2'), untracked: true }
    expect(pickerOptions([minyak, p('a')], undefined).map((o) => o.hint)).toEqual(['MG2 · Belum memakai stok', 'SKU-a'])
    const ids = trackUntracked(new Set(), minyak)
    expect([...ids]).toEqual(['m'])
    expect([...trackUntracked(ids, { id: 'm' })]).toEqual([])
    expect(UNTRACKED_PURCHASE_NOTE).toContain('stoknya mulai dihitung')
  })
})
