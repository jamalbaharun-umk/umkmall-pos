import { describe, expect, it } from 'vitest'
import { clearOfflineCaches, markWarm, scopedStore, warmIsFresh, WARM_FRESH_MS } from './scoped-store'

function fake() {
  const m = new Map<string, string>()
  const s = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size
    },
  }
  return { m, s: s as unknown as Storage }
}

describe('scopedStore', () => {
  it('keeps each actor apart and has nothing for a blank actor', () => {
    const { s } = fake()
    scopedStore(s, 'a')?.setItem('pos.member-picker.v1', '1')
    expect(scopedStore(s, 'a')?.getItem('pos.member-picker.v1')).toBe('1')
    expect(scopedStore(s, 'b')?.getItem('pos.member-picker.v1')).toBeNull()
    expect(scopedStore(s, '')).toBeNull()
    expect(scopedStore(null, 'a')).toBeNull()
  })
  it('clears every actor\'s caches and the old unscoped keys, and leaves the sale queue', () => {
    const { m, s } = fake()
    m.set('pos.member-picker.v1', 'old')
    m.set('pos.member-credit.v1::a', 'x')
    m.set('pos.till-warm.v1::b', '1')
    m.set('pos.assistant-chats.v1::a', '[]')
    m.set('pos.sale-outbox.v1', 'queue')
    clearOfflineCaches(s)
    expect([...m.keys()]).toEqual(['pos.sale-outbox.v1'])
  })
})

describe('warm-up freshness', () => {
  it('is fresh for ten minutes only', () => {
    const { s } = fake()
    const st = scopedStore(s, 'a')
    expect(warmIsFresh(st, 1000)).toBe(false)
    markWarm(st, 1000)
    expect(warmIsFresh(st, 1000 + WARM_FRESH_MS - 1)).toBe(true)
    expect(warmIsFresh(st, 1000 + WARM_FRESH_MS)).toBe(false)
    expect(warmIsFresh(null)).toBe(false)
  })
})
