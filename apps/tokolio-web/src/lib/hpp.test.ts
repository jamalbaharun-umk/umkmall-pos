import { describe, expect, it } from 'vitest'
import { costPerPortion, lineCost, marginOf, rupiah, suggestedPrice } from './hpp'

describe('suggestedPrice', () => {
  it('matches the app (apps/pos-api/src/recipes/suggest.spec.ts)', () => {
    expect(suggestedPrice(7_864, 60)).toBe(19_700)
    expect(suggestedPrice(7_232, 60)).toBe(18_100)
    expect(suggestedPrice(1, 60)).toBe(100)
    expect(suggestedPrice(6_000, 40)).toBe(10_000)
    expect(suggestedPrice(1_000, 1)).toBe(1_100)
    expect(suggestedPrice(1_000, 90)).toBe(10_000)
  })
  it('refuses what it cannot price', () => {
    expect(suggestedPrice(0, 60)).toBeNull()
    expect(suggestedPrice(1_000, 0)).toBeNull()
    expect(suggestedPrice(1_000, 91)).toBeNull()
    expect(suggestedPrice(1_000.5, 60)).toBeNull()
  })
})

describe('costPerPortion', () => {
  it('counts waste as part of what is bought', () => {
    // 1 kg rice Rp14.000, 150 g a portion, 25% waste: 14000 * 150 / 1000 / 0.75 = 2800
    expect(lineCost({ packPrice: 14_000, packSize: 1_000, used: 150, wastePercent: 25 })).toBeCloseTo(2_800)
  })
  it('adds packaging and labour per portion and rounds the total up once', () => {
    const b = costPerPortion({
      ingredients: [
        { packPrice: 14_000, packSize: 1_000, used: 150, wastePercent: 0 }, // 2100
        { packPrice: 2_000, packSize: 3, used: 1, wastePercent: 0 }, // 666.67
      ],
      packagingPerPortion: 1_000,
      laborPerBatch: 50_000,
      portionsPerBatch: 30, // 1666.67
    })
    expect(b).toEqual({ ingredients: 2_767, packaging: 1_000, labor: 1_667, total: 5_434 })
  })
  it('skips incomplete lines and never divides by zero', () => {
    const b = costPerPortion({
      ingredients: [{ packPrice: 10_000, packSize: 0, used: 5, wastePercent: 0 }],
      packagingPerPortion: Number.NaN,
      laborPerBatch: 10_000,
      portionsPerBatch: 0,
    })
    expect(b.total).toBe(0)
  })
  it('does not turn float noise on an exact figure into an extra rupiah', () => {
    expect(costPerPortion({ ingredients: [{ packPrice: 3, packSize: 0.3, used: 0.1, wastePercent: 0 }], packagingPerPortion: 0, laborPerBatch: 0, portionsPerBatch: 1 }).total).toBe(1)
  })
})

describe('marginOf and rupiah', () => {
  it('reads a margin and formats money', () => {
    expect(marginOf(10_000, 4_000)).toBe(60)
    expect(marginOf(0, 4_000)).toBeNull()
    expect(rupiah(12_500)).toBe('Rp12.500')
  })
})
