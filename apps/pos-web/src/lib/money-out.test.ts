import { describe, expect, it } from 'vitest'
import { BIG_AMOUNT, MAX_OPENING_CASH, needsExtraCheck } from './money-out'

describe('money going out (design 50)', () => {
  it('asks for an extra tick only above Rp10.000.000', () => {
    expect(needsExtraCheck(BIG_AMOUNT)).toBe(false)
    expect(needsExtraCheck(BIG_AMOUNT + 1)).toBe(true)
    expect(needsExtraCheck(20_000)).toBe(false)
  })

  it('caps an opening float at Rp100.000.000', () => {
    expect(MAX_OPENING_CASH).toBe(100_000_000)
  })
})
