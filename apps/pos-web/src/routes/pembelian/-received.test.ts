import { describe, expect, it } from 'vitest'
import { defaultBuyUnit, defaultPay, lineBody, needsShift, orderTotal, perBase, unpaidOf, withMeasures } from './-received'

const dus = { id: 'u1', name: 'Dus', unitQty: 40 }

describe('purchase lines bought per dus (feature 61)', () => {
  it('2 dus of 40 at Rp110.000: 80 pcs, Rp2.750 each, not rounded', () => {
    expect(perBase({ productId: 'p', qty: '2', unitCost: '110.000', unitId: 'u1' }, dus)).toEqual({
      qty: 80,
      costEach: 2_750,
      rounded: false,
    })
  })
  it('rounds the cost per pcs up and says so, while the total stays the invoice figure', () => {
    const line = { productId: 'p', qty: '1', unitCost: '10rb', unitId: 'u3' }
    expect(perBase(line, { id: 'u3', name: 'Pak', unitQty: 3 })).toEqual({ qty: 3, costEach: 3_334, rounded: true })
    expect(orderTotal([line])).toBe(10_000)
  })
  it('sends per-unit fields for a dus line and base fields for a pcs line', () => {
    expect(lineBody({ productId: 'p', qty: '2', unitCost: '110rb', unitId: 'u1' })).toEqual({
      productId: 'p',
      expiresAt: null,
      unitId: 'u1',
      unitCount: 2,
      unitPrice: 110_000,
    })
    expect(lineBody({ productId: 'p', qty: '5', unitCost: '2.000', expiresAt: '2027-01-31' })).toEqual({
      productId: 'p',
      expiresAt: '2027-01-31',
      qty: 5,
      unitCost: 2_000,
    })
  })
})

describe('the payment step', () => {
  const closed = { canUse: true, open: false, autoOpen: false }
  it('defaults to Lunas from the drawer, or outside it for someone who may not use the drawer', () => {
    expect(defaultPay(closed)).toEqual({ lunas: true, source: 'drawer' })
    expect(defaultPay({ ...closed, canUse: false })).toEqual({ lunas: true, source: 'outside' })
  })
  it('offers Buka shift first only for a drawer payment with no shift that pos-api will not open itself', () => {
    expect(needsShift({ lunas: true, source: 'drawer' }, closed)).toBe(true)
    expect(needsShift({ lunas: true, source: 'drawer' }, { ...closed, autoOpen: true })).toBe(false)
    expect(needsShift({ lunas: true, source: 'drawer' }, { ...closed, open: true })).toBe(false)
    expect(needsShift({ lunas: true, source: 'outside' }, closed)).toBe(false)
    expect(needsShift({ lunas: false, source: 'drawer' }, closed)).toBe(false)
  })
  it('Belum dibayar is nothing when Lunas, the total when paid later', () => {
    expect(unpaidOf({ lunas: true, source: 'drawer' }, 220_000)).toBe(0)
    expect(unpaidOf({ lunas: false, source: 'drawer' }, 220_000)).toBe(220_000)
  })
})

describe('a refused Simpan pembelian says what to do', () => {
  it('points to outside the drawer or paying later, never to a smaller amount', async () => {
    const { refusalTodo } = await import('./-debt')
    const fmt = (n: number) => `Rp${n}`
    expect(refusalTodo('DRAWER_INSUFFICIENT', { drawerCash: 0 }, fmt, 'purchase')).toBe(
      'Laci sekarang berisi Rp0. Pilih Di luar laci, atau Bayar nanti.',
    )
    expect(refusalTodo('SHIFT_REQUIRED', {}, fmt, 'purchase')).toBe('Buka kasir dulu, pilih Di luar laci, atau Bayar nanti.')
  })
})

describe('a saved line on the purchase page', () => {
  it('names the unit bought and says when the cost per pcs was rounded', async () => {
    const { costText, qtyText } = await import('./-received')
    const fmt = (n: number) => `Rp${n}`
    const pak = { qty: 3, unitCost: 3_334, unitName: 'Pak', unitCount: 1, unitPrice: 10_000 }
    expect(qtyText(pak)).toBe('1 Pak (3)')
    expect(costText(pak, fmt)).toBe('Rp10000 per pak · Rp3334 per satuan (dibulatkan)')
    expect(costText({ qty: 80, unitCost: 2_750, unitName: 'Dus', unitCount: 2, unitPrice: 110_000 }, fmt)).toBe(
      'Rp110000 per dus · Rp2750 per satuan',
    )
    expect(costText({ qty: 5, unitCost: 2_000 }, fmt)).toBe('Rp2000')
    expect(qtyText({ qty: 5 })).toBe('5')
  })
})

describe('weighed goods bought per kg (R9 a7-01)', () => {
  const flour = withMeasures({ unit: 'gram', units: [] })
  it('offers kg and ons for gram, liter for ml, nothing extra for pcs', () => {
    expect(flour.units.map((u) => `${u.name}:${u.unitQty}`)).toEqual(['kg:1000', 'ons:100'])
    expect(withMeasures({ unit: 'ml', units: [] }).units.map((u) => u.name)).toEqual(['liter'])
    const dus = { id: 'd1', name: 'Dus', unitQty: 40 }
    expect(withMeasures({ unit: 'pcs', units: [dus] }).units).toEqual([dus])
    // Applying it twice adds nothing.
    expect(withMeasures(flour).units).toHaveLength(2)
  })
  it('starts a gram product per kg and sends it as a measure: 5 kg at Rp15.000 is 5.000 gram at Rp15', () => {
    const kg = defaultBuyUnit(flour)!
    expect(kg.name).toBe('kg')
    expect(defaultBuyUnit({ unit: 'pcs', units: [] })).toBeUndefined()
    const line = { productId: 'p', qty: '5', unitCost: '15.000', unitId: kg.id }
    expect(lineBody(line)).toEqual({ productId: 'p', expiresAt: null, measure: 'kg', unitCount: 5, unitPrice: 15000 })
    expect(perBase(line, kg)).toEqual({ qty: 5000, costEach: 15, rounded: false })
  })
})
