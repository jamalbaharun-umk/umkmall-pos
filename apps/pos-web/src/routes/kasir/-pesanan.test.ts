import { describe, expect, it } from 'vitest'
import { orderMeta, priceChange, rejectReady, waitText } from './-pesanan'

describe('Pesanan masuk (G2b)', () => {
  it('shows the wait only from 30 minutes on (K8)', () => {
    const base = { buyerName: 'Bu Ani', createdAt: '2026-12-15T03:42:00Z', delivery: true }
    expect(orderMeta({ ...base, waitedMinutes: null })).toBe('Bu Ani, 10.42, Diantar')
    expect(orderMeta({ ...base, delivery: false, waitedMinutes: 45 })).toBe('Bu Ani, 10.42, Ambil di toko, menunggu 45 menit')
    expect(waitText(120)).toBe('2 jam')
    expect(waitText(130)).toBe('2 jam 10 menit')
  })

  it('names a price change and a product no longer sold', () => {
    const l = { productId: 'g', name: 'gula', qty: 1, price: 12_000 }
    expect(priceChange({ ...l, priceNow: 12_000 })).toBeNull()
    expect(priceChange({ ...l, priceNow: 12_500 })).toMatch(/^Harga gula naik Rp500 sejak dipesan/)
    expect(priceChange({ ...l, priceNow: 11_000 })).toMatch(/turun Rp1\.000/)
    expect(priceChange({ ...l, priceNow: null })).toMatch(/sudah tidak dijual/)
  })

  it('asks a note only for Lainnya', () => {
    expect(rejectReady(null, '')).toBe(false)
    expect(rejectReady('no_chat', '')).toBe(true)
    expect(rejectReady('other', ' ')).toBe(false)
    expect(rejectReady('other', 'tutup')).toBe(true)
  })
})
