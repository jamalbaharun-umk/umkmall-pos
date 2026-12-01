import { describe, expect, it } from 'vitest'
import { asOfText, keepCredit, keptCredit, localLimitRefusal, queuedKasbonOf } from './-credit-cache'

const memory = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}
const credit = { owed: 100_000, overdueDays: 0, creditLimit: 200_000, defaultDueDays: 14 }

describe('offline kasbon limit (co-02)', () => {
  it('keeps the last known balance of a customer and nothing for another', () => {
    const s = memory()
    keepCredit(s, 'm1', credit)
    expect(keptCredit(s, 'm1')).toEqual({ ...credit, at: expect.any(String) })
    expect(keptCredit(s, 'm2')).toBeNull()
    expect(keptCredit(null, 'm1')).toBeNull()
  })
  it('remembers when the balance was read, for the "as of" line', () => {
    const s = memory()
    keepCredit(s, 'm1', credit, new Date('2026-12-01T04:30:00.000Z'))
    expect(keptCredit(s, 'm1')?.at).toBe('2026-12-01T04:30:00.000Z')
  })
  it('counts the unpaid part of the customer’s queued kasbon only', () => {
    const q = [
      { amount: 50_000, body: { memberId: 'm1', paid: 10_000 } },
      { amount: 30_000, body: { memberId: 'm2' } },
      { amount: 20_000, body: { memberId: 'm1' } },
    ]
    expect(queuedKasbonOf(q, 'm1')).toBe(60_000)
  })
  it('lets a kasbon through that fits the limit, balance and queue included', () => {
    expect(localLimitRefusal(credit, 40_000, 60_000)).toBeNull()
    expect(localLimitRefusal({ ...credit, creditLimit: null }, 0, 9_000_000)).toBeNull()
  })
  it('refuses one past the limit and says how much is still allowed', () => {
    expect(localLimitRefusal(credit, 40_000, 70_000)).toEqual({ limit: 200_000, owed: 140_000, amount: 70_000, maxAllowed: 60_000 })
    expect(localLimitRefusal(credit, 150_000, 10_000)?.maxAllowed).toBe(0)
  })
})

describe('as-of line', () => {
  it('names the time of the last sync, or says it is unknown', () => {
    expect(asOfText('2026-12-01T04:30:00.000Z')).toMatch(/^Saldo dari HP, terakhir diperbarui .+\.$/)
    expect(asOfText(undefined)).toMatch(/belum tahu kapan/)
  })
})
