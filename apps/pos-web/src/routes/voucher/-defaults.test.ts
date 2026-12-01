import { describe, expect, it } from 'vitest'
import { isUnlimitedKuota, storeDay, UNLIMITED_KUOTA } from './-defaults'
import { toBody, type Field } from '../pelanggan/-form'

describe('voucher defaults (F9-04)', () => {
  it('starts today in Jakarta and ends 30 days later, across a month end', () => {
    // 17:30 UTC on 30 Nov is already 1 Dec in Jakarta.
    const now = new Date('2026-11-30T17:30:00Z')
    expect(storeDay(0, now)).toBe('2026-12-01')
    expect(storeDay(30, now)).toBe('2026-12-31')
    expect(storeDay(30, new Date('2026-11-30T03:00:00Z'))).toBe('2026-12-30')
  })
  it('sends a blank quota as the unlimited value and reads it back as unlimited after uses', () => {
    const fields: Field[] = [{ name: 'kuota', label: 'Kuota', type: 'number', optional: true, blankAs: UNLIMITED_KUOTA }]
    expect(toBody(fields, { kuota: '' })).toEqual({ kuota: UNLIMITED_KUOTA })
    expect(toBody(fields, { kuota: '50' })).toEqual({ kuota: 50 })
    expect(isUnlimitedKuota(UNLIMITED_KUOTA - 1200)).toBe(true)
    expect(isUnlimitedKuota(100)).toBe(false)
  })
})
