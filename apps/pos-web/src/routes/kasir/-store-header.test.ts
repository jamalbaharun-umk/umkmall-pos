import { describe, expect, it } from 'vitest'
import { receiptFooterText, receiptPaper, storeHeaderLines, storeHeaderOf } from './-store-header-lines'

describe('storeHeaderLines', () => {
  it('prints the name and address the profile has', () => {
    expect(storeHeaderLines({ name: ' Warung Bu Sari ', address: 'Jl. Mawar 2', hasLogo: false })).toEqual({
      name: 'WARUNG BU SARI',
      address: 'Jl. Mawar 2',
      phone: '',
    })
    expect(storeHeaderLines({ name: 'W', address: 'A', phone: ' 0812-5550-1234 ', hasLogo: false }).phone).toBe('0812-5550-1234')
  })
  it('prints nothing for a store without a profile or a profile that could not be read', () => {
    expect(storeHeaderLines({ name: null, address: null, hasLogo: false })).toEqual({ name: '', address: '', phone: '' })
    expect(storeHeaderLines(null)).toEqual({ name: '', address: '', phone: '' })
  })
})

describe('receiptFooterText (F9-08)', () => {
  it("prints the store's own last line, else the default", () => {
    expect(receiptFooterText({ name: 'W', address: '', receiptFooter: ' Follow IG @tokosari ', hasLogo: false })).toBe('Follow IG @tokosari')
    expect(receiptFooterText({ name: 'W', address: '', receiptFooter: '  ', hasLogo: false })).toBe('Terima kasih, sampai jumpa lagi')
    expect(receiptFooterText(null)).toBe('Terima kasih, sampai jumpa lagi')
  })
})

describe('receiptPaper (F9-08)', () => {
  it('lays the receipt out for 80 mm only when the store says so, else 58 mm', () => {
    expect(receiptPaper({ name: 'W', address: '', receiptPaperWidth: 80, hasLogo: false }).mm).toBe(80)
    expect(receiptPaper({ name: 'W', address: '', receiptPaperWidth: 58, hasLogo: false }).className).toContain('print:w-[58mm]')
    expect(receiptPaper(null).mm).toBe(58)
  })
})

describe('storeHeaderOf', () => {
  it('carries every field the receipt reads from GET /store/profile, footer and paper included', () => {
    expect(
      storeHeaderOf({
        name: 'Toko Sari Baru',
        address: 'Jl Pasar Baru no 1',
        phone: '0812-5550-1234',
        receiptFooter: 'IG @tokosari',
        receiptPaperWidth: 80,
        hasLogo: true,
      }),
    ).toEqual({
      name: 'Toko Sari Baru',
      address: 'Jl Pasar Baru no 1',
      phone: '0812-5550-1234',
      receiptFooter: 'IG @tokosari',
      receiptPaperWidth: 80,
      hasLogo: true,
    })
    // so the receipt prints the store's own line on its paper, not the fallback
    const store = storeHeaderOf({ name: 'T', address: '', receiptFooter: 'IG @tokosari', receiptPaperWidth: 80, hasLogo: false })
    expect(receiptFooterText(store)).toBe('IG @tokosari')
    expect(receiptPaper(store).mm).toBe(80)
  })
  it('reads a missing or odd field as unset', () => {
    expect(storeHeaderOf({})).toEqual({
      name: null,
      address: null,
      phone: null,
      receiptFooter: null,
      receiptPaperWidth: 58,
      hasLogo: false,
    })
    expect(storeHeaderOf({ receiptPaperWidth: 76, receiptFooter: 5 }).receiptPaperWidth).toBe(58)
  })
})
