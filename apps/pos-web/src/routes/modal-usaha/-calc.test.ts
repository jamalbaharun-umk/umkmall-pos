import { describe, expect, it } from 'vitest'
import {
  effectiveCost,
  effectiveOfFlat,
  estimate,
  flatCost,
  instalments,
  MAX_RUPIAH,
  MIN_AMOUNT,
  parseRate,
  parseRupiah,
  shareWords,
  TERMS,
} from './-calc'

describe('hitung cicilan', () => {
  it('reads rates and rupiah as typed', () => {
    expect(parseRate('')).toBeNull()
    expect(parseRate('6')).toBe(6)
    expect(parseRate('6,5')).toBe(6.5)
    expect(parseRate('51')).toBe('bad')
    expect(parseRate('enam')).toBe('bad')
    expect(parseRupiah('Rp10.000.000')).toBe(10_000_000)
    expect(parseRupiah('')).toBe(0)
  })

  it('matches the design: 10 juta, 6% flat, 12 months', () => {
    expect(flatCost(10_000_000, 6, 12)).toBe(600_000)
    expect(instalments(10_600_000, 12)).toEqual({ base: 883_400, last: 882_600 })
    // 6% flat is about 11% a year on what is still owed.
    expect(effectiveOfFlat(10_000_000, 600_000, 12)).toBe(11)
  })

  it('computes an annuity for efektif', () => {
    // 10 juta at 12% effective over 12 months: 888.488,x a month, 661.855 interest in all.
    expect(effectiveCost(10_000_000, 12, 12)).toBe(661_855)
    expect(effectiveCost(10_000_000, 0, 12)).toBe(0)
  })

  it('builds the estimate only when the needed figures are there', () => {
    expect(estimate({ kind: 'konvensional', amount: 10_000_000, months: 12, rate: null, rateKind: 'flat' })).toBeNull()
    expect(estimate({ kind: 'konvensional', amount: 10_000_000, months: 12, rate: 'bad', rateKind: 'flat' })).toBeNull()
    expect(estimate({ kind: 'konvensional', amount: 10_000_000, months: 12, rate: 6, rateKind: 'flat' })).toEqual({
      cost: 600_000,
      total: 10_600_000,
      base: 883_400,
      last: 882_600,
      effective: 11,
    })
    expect(estimate({ kind: 'syariah', amount: 10_000_000, months: 6, margin: null })).toBeNull()
    expect(estimate({ kind: 'syariah', amount: 10_000_000, months: 6, margin: 450_000 })).toMatchObject({
      total: 10_450_000,
      base: 1_741_700,
      last: 1_741_500,
      effective: null,
    })
  })

  it('says the share of profit in words', () => {
    expect([shareWords(10), shareWords(22), shareWords(27), shareWords(40), shareWords(60)]).toEqual([
      'kurang dari seperlima',
      'sekitar seperlima',
      'lebih dari seperempat',
      'lebih dari sepertiga',
      'separuh atau lebih',
    ])
  })

  it('keeps every instalment positive and every product a safe integer (PR 329 review)', () => {
    expect(parseRupiah('9'.repeat(20))).toBe(MAX_RUPIAH)
    expect(Number.isSafeInteger(MAX_RUPIAH * 5000 * 24)).toBe(true)
    // 6,55% flat: the rate in basis points, so no float drift.
    expect(flatCost(10_000_000, 6.55, 12)).toBe(655_000)
    expect(estimate({ kind: 'syariah', amount: MIN_AMOUNT - 1, months: 24, margin: 1 })).toBeNull()
    for (const months of TERMS)
      for (const amount of [MIN_AMOUNT, MIN_AMOUNT + 1, 123_456, 999_999])
        for (const rate of [0, 0.01, 6, 50]) {
          const e = estimate({ kind: 'konvensional', amount, months, rate, rateKind: 'flat' })!
          expect(e.last).toBeGreaterThan(0)
          expect(e.base * (months - 1) + e.last).toBe(e.total)
        }
  })
})
