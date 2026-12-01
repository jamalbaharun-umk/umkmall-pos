import { describe, expect, it } from 'vitest'
import { saleStateLabel } from './sale-status'

describe('saleStateLabel (F3-01)', () => {
  it('does not tell the owner to call the owner', () => {
    expect(saleStateLabel('refund_failed', true)).toBe('Refund gagal')
    expect(saleStateLabel('refund_failed', false)).toBe('Refund gagal, hubungi pemilik')
    expect(saleStateLabel('cancelled', true)).toBe('Dibatalkan')
  })
})
