import { describe, expect, it } from 'vitest'
import { lastSoldText, unsoldDetail, unsoldEmpty, unsoldFooter, unsoldValue } from './unsold'

describe('Tidak laku 30 hari wording', () => {
  it('names the last sale day, or says it never sold', () => {
    expect(lastSoldText('2026-10-02')).toBe('Terakhir terjual 2 Okt 2026')
    expect(lastSoldText(null)).toBe('Belum pernah terjual')
  })

  it('writes the units left in lower case with the last sale', () => {
    expect(unsoldDetail({ onHand: 19, unit: 'PCS', lastSoldAt: null })).toBe('Sisa 19 pcs · Belum pernah terjual')
  })

  it('says how many and the money held, and when only some are shown', () => {
    expect(unsoldFooter(2, 2, 135_000)).toBe('2 barang. Modal yang tertahan Rp135.000.')
    expect(unsoldFooter(12, 5, 1_500_000)).toBe('Menampilkan 5 dari 12 barang. Modal yang tertahan Rp1.500.000.')
  })

  it('never shows Rp0 for an item without a purchase price', () => {
    expect(unsoldValue(0)).toBe('Harga beli belum diisi')
    expect(unsoldValue(40_000)).toBe('Rp40.000')
  })

  it('says why the list is empty: no stocked goods, or everything sold', () => {
    expect(unsoldEmpty(0, 'Kategori kosong')).toBe('Tidak ada barang berstok di kategori Kategori kosong.')
    expect(unsoldEmpty(0)).toBe('Belum ada barang yang punya stok.')
    expect(unsoldEmpty(3, 'Minuman')).toBe('Semua barang berstok terjual dalam 30 hari terakhir atau baru ditambahkan bulan ini.')
  })
})
