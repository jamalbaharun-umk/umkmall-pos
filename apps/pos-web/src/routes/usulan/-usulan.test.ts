import { describe, expect, it } from 'vitest'
import {
  greeting,
  type KasbonCustomer,
  kasbonMessage,
  marginOf,
  type Proposals,
  remindedText,
  slicePage,
  tabCounts,
  voucherSentence,
  winbackMessage,
  winbackVoucher,
} from './-usulan'

const base: Proposals = {
  checkedAt: '2026-12-15T00:00:00Z',
  priceTargetPercent: 10,
  price: [
    { key: 'a:38000', productId: 'a', name: 'Minyak', unit: 'PCS', price: 36000, cost: 34200, previousCost: 33000, proposedPrice: 38000, marginNow: 5, marginNew: 10 },
  ],
  winback: { customers: [{ memberId: 'm', name: 'Bu Sri', phone: null, goneDays: 24, usualGap: 7 }] },
  kasbon: null,
  restock: { products: 3, out: 1, suppliers: [] },
}

describe('usulan', () => {
  it('counts what each card names (price cards, people, products) and leaves out dismissed ones', () => {
    expect(tabCounts(base, new Set())).toEqual({ Semua: 5, Harga: 1, 'Pelanggan lama': 1, Kasbon: 0, Belanja: 3 })
    expect(tabCounts(base, new Set(['price/a:38000', 'restock/list'])).Semua).toBe(1)
    const kasbon: Proposals['kasbon'] = {
      customers: [1, 2, 3, 4].map((i) => ({ memberId: `k${i}` }) as KasbonCustomer),
      youngCount: 7,
      total: 400000,
    }
    expect(tabCounts({ ...base, kasbon }, new Set()).Kasbon).toBe(4)
  })

  it('greets by the hour', () => {
    expect([greeting(7), greeting(12), greeting(16), greeting(20)]).toEqual([
      'Selamat pagi',
      'Selamat siang',
      'Selamat sore',
      'Selamat malam',
    ])
  })

  it('puts the voucher sentence before the closing thanks, and only when ticked', () => {
    const body = 'sudah lama tidak mampir ke Toko A. Terima kasih.'
    expect(winbackMessage(8, 'Bu Sri', body, null)).toBe('Selamat pagi Bu Sri, sudah lama tidak mampir ke Toko A. Terima kasih.')
    const v = voucherSentence('MAMPIR1512', 5000, '28 Desember')
    expect(winbackMessage(8, 'Bu Sri', body, v)).toBe(
      'Selamat pagi Bu Sri, sudah lama tidak mampir ke Toko A. Ada potongan Rp5.000 dengan kode MAMPIR1512 sampai 28 Desember. Terima kasih.',
    )
    expect(winbackMessage(8, 'Bu Sri', 'mampir ya', v)).toContain('mampir ya Ada potongan')
  })

  it('writes the kasbon reminder with the amount', () => {
    expect(kasbonMessage(16, 'Pak Darto', 'Toko A', 200000)).toBe(
      'Selamat sore Pak Darto, mengingatkan kasbon di Toko A Rp200.000. Kalau sudah ada rezeki, bisa dibayar di toko atau dicicil. Terima kasih.',
    )
  })

  it('makes a 14-day voucher with a dated code', () => {
    const v = winbackVoucher(new Date(2026, 11, 15), 6)
    expect(v.code).toBe('MAMPIR1512')
    expect(v.body).toMatchObject({ type: 'flat', nominal: 5000, kuota: 6, startDate: '2026-12-15', expired: '2026-12-28' })
  })

  it('rounds the margin down and pages lists', () => {
    expect(marginOf(36000, 34200)).toBe(5)
    expect(marginOf(0, 10)).toBe(0)
    expect(slicePage([1, 2, 3, 4, 5], 2, 2)).toEqual([3, 4])
    expect(slicePage([1, 2, 3], 9, 2)).toEqual([3])
    expect(remindedText(null)).toBe('Belum pernah diingatkan.')
  })
})
