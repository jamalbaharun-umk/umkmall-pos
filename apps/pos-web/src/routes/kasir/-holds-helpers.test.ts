import { describe, expect, it } from 'vitest'
import { holdLabel, openedNotice } from './-holds-helpers'

describe('held cart wording', () => {
  it('shows the number and the Jakarta time', () => {
    expect(holdLabel(3, '2026-11-30T07:05:00Z')).toBe('Tahan #3 · 14.05')
  })
  it('falls back to the number alone on a bad time', () => {
    expect(holdLabel(3, 'nope')).toBe('Tahan #3')
  })
  it('says how many lines were left out when opened', () => {
    expect(openedNotice(3, 2, 2)).toBe('Tahan #3 dibuka.')
    expect(openedNotice(3, 1, 3)).toBe('Tahan #3 dibuka. 2 barang tidak dijual lagi dan tidak ikut dibuka.')
  })
})
