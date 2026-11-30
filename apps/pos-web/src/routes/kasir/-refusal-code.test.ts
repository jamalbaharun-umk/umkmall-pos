import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TILL_UPPER_CODES, tillCodeOf } from './-refusal-code'

describe('tillCodeOf', () => {
  it('passes the payment flow codes and the upper-case codes a till screen acts on', () => {
    expect(tillCodeOf('merchant_not_active')).toBe('merchant_not_active')
    expect(tillCodeOf('INGREDIENT_SHORT')).toBe('INGREDIENT_SHORT')
    expect(tillCodeOf('DISCOUNT_APPROVAL_REQUIRED')).toBe('DISCOUNT_APPROVAL_REQUIRED')
  })

  it('keeps every other code from the till', () => {
    for (const code of ['PHONE_DUPLICATE', 'PRODUCT_HAS_STOCK', 'QUANTITY_TOO_LARGE', 'Mixed_Case', '', 42, null])
      expect(tillCodeOf(code)).toBeUndefined()
  })

  it('lists exactly the upper-case codes the till screens branch on', () => {
    const src = ['index.tsx', '-helper-till.tsx'].map((f) => readFileSync(join(__dirname, f), 'utf8')).join('\n')
    const branched = [...new Set([...src.matchAll(/\.code === '([A-Z][A-Z_]+)'/g)].map((m) => m[1]))].sort()
    expect(branched).toEqual([...TILL_UPPER_CODES].sort())
  })
})
