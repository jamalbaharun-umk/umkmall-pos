import { describe, expect, it } from 'vitest'
import { receiptDateTime, receiptFooterText, receiptHeaderLines, saleLine, storeLines } from './receipt-header'

describe('receipt header (owner request 1 Dec 2026)', () => {
  it('writes the store name in capitals and keeps only the lines the profile has', () => {
    expect(storeLines({ name: ' Toko Sari Baru ', address: ' Jl Pasar Baru no 1 ', phone: '' })).toEqual({
      name: 'TOKO SARI BARU',
      address: 'Jl Pasar Baru no 1',
      phone: '',
    })
    expect(storeLines(null)).toEqual({ name: '', address: '', phone: '' })
  })

  it('dates the receipt as dd/mm/yyyy hh.mm in Jakarta time', () => {
    expect(receiptDateTime('2040-10-12T08:05:00Z')).toBe('12/10/2040 15.05')
    expect(receiptDateTime('2026-11-30T17:30:00Z')).toBe('01/12/2026 00.30')
    expect(receiptDateTime('2026-11-30T17:30:00Z', 'Asia/Makassar')).toBe('01/12/2026 01.30')
  })

  it('names the receipt number and who sold', () => {
    expect(saleLine(4, 'Rina')).toBe('No. 4 · Kasir: Rina')
    expect(saleLine(4, ' ')).toBe('No. 4')
    expect(saleLine('T-1', 'Bu Sari')).toBe('No. T-1 · Kasir: Bu Sari')
  })

  it('puts it together in order: store, address, phone, date, number and cashier', () => {
    expect(
      receiptHeaderLines(
        { name: 'Toko Sari Baru', address: 'Jl Pasar Baru no 1 kelurahan jatiwarna. Warna warni', phone: '0812' },
        { number: 4, cashier: 'Rina' },
        '2040-10-12T08:05:00Z',
      ),
    ).toEqual([
      'TOKO SARI BARU',
      'Jl Pasar Baru no 1 kelurahan jatiwarna. Warna warni',
      'Telp. 0812',
      '12/10/2040 15.05',
      'No. 4 · Kasir: Rina',
    ])
  })

  it("ends with the store's own line, else the default", () => {
    expect(receiptFooterText({ receiptFooter: ' IG @tokosari ' })).toBe('IG @tokosari')
    expect(receiptFooterText({ receiptFooter: '' })).toBe('Terima kasih, sampai jumpa lagi')
    expect(receiptFooterText(null)).toBe('Terima kasih, sampai jumpa lagi')
  })
})
