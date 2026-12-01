import { describe, expect, it } from 'vitest'
import { receiptFooterText, receiptPaper, receiptStoreOf, storeHeaderLines } from './-store-header-lines'

describe('storeHeaderLines', () => {
  it('prints the name and address the profile has', () => {
    expect(storeHeaderLines({ name: ' Warung Bu Sari ', address: 'Jl. Mawar 2', hasLogo: false })).toEqual({
      name: 'Warung Bu Sari',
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
  it("prints the store's own last line, else Terima kasih", () => {
    expect(receiptFooterText({ name: 'W', address: '', receiptFooter: ' Follow IG @tokosari ', hasLogo: false })).toBe('Follow IG @tokosari')
    expect(receiptFooterText({ name: 'W', address: '', receiptFooter: '  ', hasLogo: false })).toBe('Terima kasih')
    expect(receiptFooterText(null)).toBe('Terima kasih')
  })
})

describe('receiptPaper (F9-08)', () => {
  it('lays the receipt out for 80 mm only when the store says so, else 58 mm', () => {
    expect(receiptPaper({ name: 'W', address: '', receiptPaperWidth: 80, hasLogo: false }).mm).toBe(80)
    expect(receiptPaper({ name: 'W', address: '', receiptPaperWidth: 58, hasLogo: false }).className).toContain('print:w-[58mm]')
    expect(receiptPaper(null).mm).toBe(58)
  })
})

describe('receiptStoreOf: the store part of a loaded receipt', () => {
  it('keeps the footer and the paper width, so the receipt prints them', () => {
    const store = receiptStoreOf({
      name: 'Toko Roti Ani',
      address: 'Jl. Kenanga 5',
      phone: '0812-5550-1234',
      receiptFooter: 'Barang yang sudah dibeli tidak dapat ditukar',
      receiptPaperWidth: 80,
      hasLogo: true,
    })
    expect(store).toEqual({
      name: 'Toko Roti Ani',
      address: 'Jl. Kenanga 5',
      phone: '0812-5550-1234',
      receiptFooter: 'Barang yang sudah dibeli tidak dapat ditukar',
      receiptPaperWidth: 80,
      hasLogo: true,
    })
    expect(receiptFooterText(store)).toBe('Barang yang sudah dibeli tidak dapat ditukar')
    expect(receiptPaper(store).mm).toBe(80)
  })
  it('falls back to Terima kasih on 58 mm paper when the profile has neither, and to nothing without a profile', () => {
    const store = receiptStoreOf({ name: 'W', address: 'A', hasLogo: false })
    expect(receiptFooterText(store)).toBe('Terima kasih')
    expect(receiptPaper(store).mm).toBe(58)
    expect(receiptStoreOf(null)).toBeNull()
  })
})
