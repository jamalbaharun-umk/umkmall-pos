import { describe, expect, it } from 'vitest'
import { paymentOutbox, waitingForReceivable, type QueuedPayment } from './-payment-outbox'

function memory() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}
const pay = (key: string, actorId = 'a', receivableId = 'r1'): QueuedPayment => ({
  key, actorId, savedAt: '2026-12-01T00:00:00Z', receivableId, memberName: 'Bu Sari', amount: 1000,
})

describe('payment outbox', () => {
  it('keeps one record per key and per actor, sends oldest first and stops at the first lost signal', async () => {
    const store = memory()
    paymentOutbox.add(store, pay('k1'))
    paymentOutbox.add(store, pay('k2'))
    paymentOutbox.add(store, pay('x', 'b'))
    expect(paymentOutbox.read(store, 'a').map((i) => i.key)).toEqual(['k1', 'k2'])
    const sentKeys: string[] = []
    const r = await paymentOutbox.flush(store, 'a', async (i) => {
      sentKeys.push(i.key)
      return i.key === 'k1' ? { ok: true } : { ok: false, status: 0, error: '' }
    })
    expect(sentKeys).toEqual(['k1', 'k2'])
    expect(r.sent).toBe(1)
    expect(r.left.map((i) => i.key)).toEqual(['k2'])
    expect(paymentOutbox.read(store, 'b')).toHaveLength(1)
  })
  it('keeps a refused payment with its message and skips it next time', async () => {
    const store = memory()
    paymentOutbox.add(store, pay('k1'))
    await paymentOutbox.flush(store, 'a', async () => ({ ok: false, status: 422, error: 'Buka kasir dulu' }))
    expect(paymentOutbox.read(store, 'a')[0]?.error).toBe('Buka kasir dulu')
    let called = 0
    await paymentOutbox.flush(store, 'a', async () => (called++, { ok: true }))
    expect(called).toBe(0)
  })
  it('lists what waits for one kasbon', () => {
    expect(waitingForReceivable([pay('1'), pay('2', 'a', 'r2')], 'r2')).toHaveLength(1)
  })
})
