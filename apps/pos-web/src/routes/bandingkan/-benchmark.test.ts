import { describe, expect, it } from 'vitest'
import { areaText, hours, monthText, rowView } from './-benchmark'

const row = (over: Partial<Parameters<typeof rowView>[0]>) =>
  rowView({ key: 'marginPct', mine: 11, median: 14, peers: 22, below: 7, above: 15, place: 32, ...over })

describe('bandingkan words', () => {
  it('names the area at the level the comparison used', () => {
    const b = { businessType: 'retail', region: { province: 'jawa tengah', city: 'kota semarang', district: 'tembalang' } }
    expect(areaText(b)).toBe('Toko kelontong di Kecamatan Tembalang, Kota Semarang')
    expect(areaText(b, 'city')).toBe('Toko kelontong di Kota Semarang (kecamatan kurang dari 10 toko)')
  })

  it('says where the store sits, with the others counted', () => {
    const v = row({})
    expect(v.place).toBe(32)
    expect(v.sentence).toBe('Dari 22 toko lain, sekitar 15 untungnya lebih besar.')
    expect(v.text).toBe('Untung 11% dari harga jual, separuh toko sejenis di atas 14%.')
    expect(row({ place: 50, below: 11, above: 11 }).sentence).toBe(
      'Mirip toko sejenis: sekitar 11 dari 22 toko lain untungnya lebih kecil.',
    )
    expect(row({ mine: null }).sentence).toBe('Belum cukup data untuk dibandingkan.')
  })

  it('turns the stock bar around: fewer days is faster', () => {
    const v = rowView({ key: 'stockDays', mine: 26, median: 17, peers: 22, below: 6, above: 16, place: 27 })
    expect(v.place).toBe(73)
    expect(v.sentence).toBe('Dari 22 toko lain, sekitar 16 stoknya lebih lambat habis terjual.')
    expect(v.text).toBe('Stok di sini habis terjual tiap 26 hari, toko sejenis di tengah tiap 17 hari.')
    expect(rowView({ key: 'stockDays', mine: 1417, median: 40, peers: 22, below: 0, above: 22, place: 0 }).text).toBe(
      'Stok di sini habis terjual dalam lebih dari setahun, toko sejenis di tengah tiap 40 hari.',
    )
  })

  it('writes growth, basket, hours and months', () => {
    expect(rowView({ key: 'growthPct', mine: -4, median: 3, peers: 9, below: 1, above: 8, place: 11 }).text).toBe(
      'Penjualan turun 4%, separuh toko sejenis di atas 3%.',
    )
    expect(rowView({ key: 'basket', mine: 23500, median: null, peers: 9, below: 4, above: 5, place: 44 }).text).toBe(
      'Rp23.500 sekali bayar.',
    )
    expect(hours(17)).toBe('17.00 sampai 19.00')
    expect(monthText('2026-11-01')).toBe('November 2026')
  })
})
