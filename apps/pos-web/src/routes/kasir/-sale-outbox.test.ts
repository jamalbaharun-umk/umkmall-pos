import { describe, expect, it } from 'vitest'
import {
  asCashSale,
  canQueueSale,
  kasbonRest,
  manualFlushNote,
  NO_SIGNAL_YET,
  nextLocalNumber,
  queuedSale,
  refusedForLimit,
  saleOutbox,
  sentText,
  tempReceiptLabel,
  withSmallerKasbon,
} from './-sale-outbox'
import type { Store } from '../../lib/outbox'

const memory = (): Store => {
  const m = new Map<string, string>()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }
}
const sale = (key: string, actorId = 'a1') =>
  queuedSale({ key, lines: [{ productId: 'p', qty: 1 }], paid: 10_000, ownerPin: '135790' }, actorId, 'Tunai', 10_000, { localNumber: 1, lines: [{ name: 'Es Teh', qty: 1 }] })

describe('sale outbox (UMK-2133 spike)', () => {
  it('queues only cash, debit and kasbon', () => {
    expect(['cash', 'debit', 'credit'].every(canQueueSale)).toBe(true)
    expect(['online', 'wallet', undefined].some(canQueueSale)).toBe(false)
  })

  it('never keeps the owner PIN or the key inside the body', () => {
    const s = sale('k1')
    expect(JSON.stringify(s.body)).not.toMatch(/135790|ownerPin|k1/)
    expect(s.key).toBe('k1')
  })

  it('sends oldest first under the same key, only for its own actor, and keeps a refusal', async () => {
    const store = memory()
    saleOutbox.add(store, sale('a'))
    saleOutbox.add(store, sale('b'))
    saleOutbox.add(store, sale('other', 'a2'))
    const seen: string[] = []
    const r = await saleOutbox.flush(store, 'a1', async (i) => {
      seen.push(i.key)
      return i.key === 'a' ? { ok: false, status: 409, error: 'Buka kasir dulu' } : { ok: true }
    })
    expect(seen).toEqual(['a', 'b'])
    expect(r.sent).toBe(1)
    expect(r.left.map((i) => [i.key, i.error])).toEqual([['a', 'Buka kasir dulu']])
    expect(saleOutbox.read(store, 'a2').map((i) => i.key)).toEqual(['other'])
  })

  it('a lost signal stops the run and keeps everything for later', async () => {
    const store = memory()
    saleOutbox.add(store, sale('a'))
    saleOutbox.add(store, sale('b'))
    const r = await saleOutbox.flush(store, 'a1', async () => ({ ok: false, status: 0, error: '' }))
    expect(r.sent).toBe(0)
    expect(r.left).toHaveLength(2)
  })

  it('gives each queued sale its own temporary number and names the real receipt once sent', () => {
    const store = memory()
    expect([nextLocalNumber(store), nextLocalNumber(store), nextLocalNumber(store)]).toEqual([1, 2, 3])
    expect(tempReceiptLabel(3)).toBe('T-3')
    expect(sentText([{ localNumber: 3, number: 124 }])).toBe('Struk T-3 sudah terkirim, sekarang Struk #124')
    expect(sentText([{ localNumber: 1, number: 5 }, { localNumber: 2, number: 6 }])).toBe('2 penjualan yang tertunda sudah terkirim')
    expect(nextLocalNumber(null)).toBeGreaterThan(0)
  })
})

describe('a kasbon refused for the limit (co-03)', () => {
  const kasbon = () => ({
    ...queuedSale(
      { key: 'k1', lines: [{ productId: 'p', qty: 1 }], paid: 20_000, memberId: 'm1', dueDays: 14, paymentMethodId: 'credit' },
      'a1',
      'Kasbon · Bu Ani',
      100_050,
      { localNumber: 4, lines: [{ name: 'Beras', qty: 1 }] },
    ),
    error: 'Melewati batas utang',
    refusal: { code: 'credit_limit_exceeded', limit: 200_000, owed: 150_000, amount: 80_050, maxAllowed: 50_000 },
  })

  it('knows a limit refusal from another one', () => {
    expect(refusedForLimit(kasbon())).toBe(true)
    expect(refusedForLimit({ ...kasbon(), refusal: { code: 'shift_closed' } })).toBe(false)
    expect(kasbonRest(kasbon())).toBe(80_050)
  })

  it('"Ubah jadi tunai" pays the whole amount rounded up, without due days, under a new key', () => {
    const c = asCashSale(kasbon(), 'cash1', 'k2')
    expect(c.key).toBe('k2')
    expect(c.label).toBe('Tunai')
    expect(c.body.paymentMethodId).toBe('cash1')
    expect(c.body.paid).toBe(100_100)
    expect(c.body.dueDays).toBeUndefined()
    expect(c.error).toBeUndefined()
    expect(c.refusal).toBeUndefined()
  })

  it('"Kurangi kasbon" raises the down payment so the rest is what may still be owed', () => {
    const c = withSmallerKasbon(kasbon(), 'k3')
    expect(c.key).toBe('k3')
    expect(kasbonRest(c)).toBe(50_000)
    expect(c.body.memberId).toBe('m1')
    expect(c.error).toBeUndefined()
  })

  it('never asks for a negative down payment', () => {
    const k = { ...kasbon(), refusal: { code: 'x', maxAllowed: 500_000 } }
    expect(withSmallerKasbon(k, 'k4').body.paid).toBe(0)
  })
})

describe('r8 follow-ups', () => {
  it('keeps what the customer handed over and the change for the temporary receipt (r8-05)', () => {
    const q = queuedSale({ key: 'k', lines: [{ productId: 'p', qty: 1 }], paid: 50_000 }, 'a1', 'Tunai', 15_000, {
      localNumber: 2,
      lines: [{ name: 'Es Teh', qty: 1 }],
      received: 50_000,
      change: 35_000,
    })
    expect(q.received).toBe(50_000)
    expect(q.change).toBe(35_000)
  })

  it('says something when "Kirim sekarang" finds no signal, and only then (r8-06)', () => {
    expect(manualFlushNote(0, 2)).toBe(NO_SIGNAL_YET)
    expect(manualFlushNote(1, 2)).toBeNull()
    expect(manualFlushNote(0, 0)).toBeNull()
  })

  it('a kasbon kept for the owner PIN is stored refused, so the send skips it (r8-04)', async () => {
    const store = memory()
    const base = sale('pin')
    saleOutbox.add(store, { ...base, error: 'Menunggu PIN pemilik', refusal: { code: 'credit_limit_exceeded', limit: 10_000, owed: 8_500, amount: 12_000, maxAllowed: 1_500 } })
    const seen: string[] = []
    const r = await saleOutbox.flush(store, 'a1', async (i) => (seen.push(i.key), { ok: true }))
    expect(seen).toEqual([])
    expect(r.left).toHaveLength(1)
  })
})
