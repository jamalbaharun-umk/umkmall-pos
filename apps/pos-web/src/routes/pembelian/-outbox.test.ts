import { describe, expect, it } from 'vitest'
import { OFFLINE_PURCHASE_NOTE, purchaseOutbox, SAVED_PURCHASE_TEXT, sentPurchasesText, type QueuedPurchase } from './-outbox'

const memory = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}
const item = (key: string, over: Partial<QueuedPurchase> = {}): QueuedPurchase => ({
  key,
  actorId: 'owner',
  savedAt: '2026-12-01T11:30:00.000Z',
  body: { supplierId: 's1', lines: [{ productId: 'p1', measure: 'kg', unitCount: 5, unitPrice: 16000 }], payment: { source: 'outside' } },
  supplierName: 'Toko Bahan',
  total: 80000,
  ...over,
})

describe('a purchase saved without signal waits on the phone (R10 a7-02)', () => {
  it('keeps one record per key and sends it under the same key when the signal is back', async () => {
    const s = memory()
    expect(purchaseOutbox.add(s, item('k1'))).toBe(true)
    expect(purchaseOutbox.add(s, item('k1'))).toBe(true)
    expect(purchaseOutbox.read(s, 'owner')).toHaveLength(1)
    const sent: string[] = []
    const r = await purchaseOutbox.flush(s, 'owner', async (i) => (sent.push(i.key), { ok: true }))
    expect(sent).toEqual(['k1'])
    expect(r).toEqual({ sent: 1, left: [] })
  })

  it('keeps waiting on a lost signal and keeps a refusal with its words', async () => {
    const s = memory()
    purchaseOutbox.add(s, item('k1'))
    purchaseOutbox.add(s, item('k2'))
    let r = await purchaseOutbox.flush(s, 'owner', async () => ({ ok: false, status: 0, error: '' }))
    expect(r.left.map((i) => i.key)).toEqual(['k1', 'k2'])
    r = await purchaseOutbox.flush(s, 'owner', async (i) => (i.key === 'k1' ? { ok: false, status: 409, error: 'Buka kasir dulu' } : { ok: true }))
    expect(r.left).toMatchObject([{ key: 'k1', error: 'Buka kasir dulu' }])
  })

  it('is kept per signed-in actor and ignores broken records', () => {
    const s = memory()
    purchaseOutbox.add(s, item('k1'))
    expect(purchaseOutbox.read(s, 'cashier')).toEqual([])
    s.setItem('pos.purchase-outbox.v1', JSON.stringify([{ key: 'x', actorId: 'owner', body: null, supplierName: 'a', total: 1 }]))
    expect(purchaseOutbox.read(s, 'owner')).toEqual([])
  })

  it('says plainly what waits and what needs signal', () => {
    expect(SAVED_PURCHASE_TEXT).toContain('dikirim otomatis saat sinyal kembali')
    expect(OFFLINE_PURCHASE_NOTE).toContain('"Simpan, barang belum datang" perlu sinyal')
    expect(sentPurchasesText(1)).toBe('1 pembelian terkirim')
    expect(sentPurchasesText(3)).toBe('3 pembelian terkirim')
  })
})
