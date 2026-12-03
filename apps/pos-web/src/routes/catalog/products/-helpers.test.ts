import { describe, expect, it } from 'vitest'
import { belowCostText, createdToast, clearRowErrors, costPerUnit, hasSellingPrice, hiddenSellingPrice, profitText, formatRp, typeOnCreate, tierErrors, tiersToInput, unitErrors, unitHint, unitRowsOf, unitsToInput } from './-helpers'

describe('unit rows', () => {
  it('accepts the design example (dus of 24 at Rp78.000)', () => {
    expect(unitErrors([{ name: 'Dus', unitQty: '24', price: '78.000' }], 'pcs')).toEqual({})
    expect(unitsToInput([{ name: ' Dus ', unitQty: '24', price: '78.000' }])).toEqual([
      { name: 'Dus', unitQty: 24, price: 78000 },
    ])
  })
  it('refuses pack sizes 0, 1, negative and decimal, and prices that are not whole rupiah', () => {
    for (const q of ['0', '1', '-3', '2,5', '', '10001'])
      expect(unitErrors([{ name: 'Dus', unitQty: q, price: '100' }], 'pcs')['units.0.unitQty']).toBeTruthy()
    for (const p of ['0', '-1', '1,5', ''])
      expect(unitErrors([{ name: 'Dus', unitQty: '2', price: p }], 'pcs')['units.0.price']).toBeTruthy()
  })
  it('refuses a duplicate name in any case and the base unit name', () => {
    const e = unitErrors(
      [
        { name: 'Dus', unitQty: '24', price: '100' },
        { name: 'dus', unitQty: '12', price: '100' },
        { name: 'PCS', unitQty: '6', price: '100' },
      ],
      'pcs',
    )
    expect(e['units.0.name']).toBeUndefined()
    expect(e['units.1.name']).toBeTruthy()
    expect(e['units.2.name']).toBeTruthy()
  })
  it('round-trips server units into rows', () => {
    expect(unitRowsOf([{ name: 'Dus', unitQty: 24, price: 78000 }])).toEqual([
      { name: 'Dus', unitQty: '24', price: '78000' },
    ])
    expect(unitRowsOf(undefined)).toEqual([])
  })
})

describe('tier rows', () => {
  const ok = [
    { minQty: '12', price: '3.300' },
    { minQty: '48', price: '3.200' },
  ]
  it('accepts rising quantities with falling prices at or below the base price', () => {
    expect(tierErrors(ok, '3.500')).toEqual({})
    expect(tiersToInput(ok)).toEqual([
      { minQty: 12, price: 3300 },
      { minQty: 48, price: 3200 },
    ])
  })
  it('refuses minQty below 2, equal or descending', () => {
    expect(tierErrors([{ minQty: '1', price: '3000' }], '3500')['priceTiers.0.minQty']).toBeTruthy()
    const e = tierErrors(
      [
        { minQty: '12', price: '3300' },
        { minQty: '12', price: '3200' },
      ],
      '3500',
    )
    expect(e['priceTiers.1.minQty']).toBeTruthy()
  })
  it('refuses a price that does not fall or is above the base price', () => {
    const e = tierErrors(
      [
        { minQty: '12', price: '3300' },
        { minQty: '48', price: '3300' },
      ],
      '3500',
    )
    expect(e['priceTiers.1.price']).toBeTruthy()
    expect(tierErrors([{ minQty: '12', price: '3600' }], '3500')['priceTiers.0.price']).toBeTruthy()
  })
  it('does not blame the tier for a missing base price', () => {
    expect(tierErrors(ok, '')).toEqual({})
  })
})

describe('hints and formatting', () => {
  it('shows the price per base unit and the saving', () => {
    expect(unitHint({ name: 'Dus', unitQty: '24', price: '78000' }, 'pcs', '3500')).toBe(
      'Setara Rp3.250 per pcs. Beli 1 Dus hemat Rp6.000.',
    )
  })
  it('says "sekitar" for a fraction and omits a saving that is not one', () => {
    expect(unitHint({ name: 'Dus', unitQty: '3', price: '10000' }, 'pcs', '3000')).toBe('Setara sekitar Rp3.333 per pcs.')
  })
  it('is null until the numbers are valid', () => {
    expect(unitHint({ name: 'Dus', unitQty: '1', price: '100' }, 'pcs', '50')).toBeNull()
    expect(unitHint({ name: 'Dus', unitQty: '', price: '' }, 'pcs', '50')).toBeNull()
  })
  it('formats rupiah with dots', () => {
    expect(formatRp(1250000)).toBe('Rp1.250.000')
    expect(formatRp(0)).toBe('Rp0')
  })
})

describe('clearRowErrors', () => {
  const errors = { 'units.0.price': 'a', 'units.1.name': 'b', units: 'c', name: 'd' }
  it('clears one row (and the list-level message) or the whole list, leaving other fields', () => {
    expect(clearRowErrors(errors, 'units', 0)).toEqual({ 'units.1.name': 'b', name: 'd' })
    expect(clearRowErrors(errors, 'units')).toEqual({ name: 'd' })
  })
  it('returns the same object when nothing matches', () => {
    expect(clearRowErrors(errors, 'priceTiers')).toBe(errors)
  })
})

describe('profitText', () => {
  const money = (n: number) => `Rp${n}`
  it('says "Belum diketahui" while no cost was filled, never the selling price', () => {
    expect(profitText(15000, 0, money)).toBe('Belum diketahui')
    expect(profitText(15000, undefined, money)).toBe('Belum diketahui')
    expect(profitText(15000, 9000, money)).toBe('Rp6000')
  })
})

describe('typeOnCreate', () => {
  it('sells a new product without stock counting while Stok awal is empty (F1-02)', () => {
    expect(typeOnCreate('product', '')).toBe('non_stock')
    expect(typeOnCreate('product', '  ')).toBe('non_stock')
  })
  it('keeps counting once a number is typed, 0 included, and leaves other types alone', () => {
    expect(typeOnCreate('product', '0')).toBe('product')
    expect(typeOnCreate('product', '12')).toBe('product')
    expect(typeOnCreate('ingredient', '')).toBe('ingredient')
    expect(typeOnCreate('service', '')).toBe('service')
  })
})

describe('cost help (a6-12, a6-20)', () => {
  it('says the loss when the price is under the cost, nothing otherwise', () => {
    expect(belowCostText(5_800, 5_000, 'PCS')).toBe(
      'Harga jual di bawah modal: rugi Rp800 per PCS. Tetap bisa disimpan, misalnya untuk harga obral.',
    )
    expect(belowCostText(5_000, 5_000, 'PCS')).toBeNull()
    expect(belowCostText(5_800, 0, 'PCS')).toBeNull()
  })
  it('works out the cost of one unit from a pack price and its content', () => {
    expect(costPerUnit(120_000, 24)).toBe(5_000)
    expect(costPerUnit(10_000, 3)).toBe(3_333)
    expect(costPerUnit(10_000, 0)).toBeNull()
    expect(costPerUnit(0, 12)).toBeNull()
  })
})

describe('ingredient price (a7-16)', () => {
  it('an ingredient has no selling price to fill in; the hidden one is its cost, at least Rp1', () => {
    expect(hasSellingPrice('ingredient')).toBe(false)
    for (const t of ['product', 'service', 'non_stock']) expect(hasSellingPrice(t)).toBe(true)
    expect(hiddenSellingPrice(0)).toBe(1)
    expect(hiddenSellingPrice(1250)).toBe(1250)
    expect(belowCostText(1250, hiddenSellingPrice(1250), 'gram')).toBeNull()
  })
})

describe('createdToast (R10 g70-09)', () => {
  it('never says an inactive product can be sold', () => {
    expect(createdToast('Kaos', { active: false, sellsWithoutStock: true })).toBe(
      'Produk Kaos dibuat, belum aktif. Nyalakan Aktif agar muncul di Kasir.',
    )
  })
  it('says an active product without stock tracking sells right away', () => {
    expect(createdToast('Kaos', { active: true, sellsWithoutStock: true })).toBe('Produk Kaos dibuat, bisa langsung dijual')
    expect(createdToast('Kaos', { active: true, sellsWithoutStock: false })).toBe('Produk Kaos dibuat')
  })
})
