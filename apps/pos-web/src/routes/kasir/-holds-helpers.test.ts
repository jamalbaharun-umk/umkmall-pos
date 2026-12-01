import { describe, expect, it } from 'vitest'
import { holdContents, holdLabel, holdTapFor, openedNotice } from './-holds-helpers'

describe('held cart wording', () => {
  it('shows the number and the Jakarta time', () => {
    expect(holdLabel(3, '2026-11-30T07:05:00Z')).toBe('Keranjang 3 · 14.05')
  })
  it('falls back to the number alone on a bad time', () => {
    expect(holdLabel(3, 'nope')).toBe('Keranjang 3')
  })
  it('says how many lines were left out when opened', () => {
    expect(openedNotice(3, 2, 2)).toBe('Keranjang 3 dibuka.')
    expect(openedNotice(3, 1, 3)).toBe('Keranjang 3 dibuka. 2 barang tidak dijual lagi dan tidak ikut dibuka.')
  })
})

describe('holdTapFor', () => {
  it('keeps the key for the same cart and renews it for a changed one', () => {
    const a = holdTapFor(null, { lines: [1] })
    expect(holdTapFor(a, { lines: [1] })).toBe(a)
    expect(holdTapFor(a, { lines: [1, 2] }).key).not.toBe(a.key)
  })
})

describe('holdContents', () => {
  it('names the first item, how many more, and the list total', () => {
    expect(holdContents('Mi goreng', 3, 15000)).toBe('Mi goreng dan 2 lainnya · sekitar Rp15.000')
    expect(holdContents('Mi goreng', 1, 5000)).toBe('Mi goreng · sekitar Rp5.000')
    expect(holdContents(null, 2, 0)).toBe('2 barang · sekitar Rp0')
  })
})
