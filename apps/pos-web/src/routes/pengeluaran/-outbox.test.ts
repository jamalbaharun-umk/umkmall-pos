import { describe, expect, it } from 'vitest'
import { addToOutbox, clearError, flushOutbox, readOutbox, removeFromOutbox, type OutboxItem, type Store } from './-outbox'

const memory = (): Store => {
  const m = new Map<string, string>()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }
}
const ME = 'actor-1'
const item = (key: string, amount = 10_000, actorId = ME): OutboxItem => ({
  key,
  actorId,
  body: { amount, category: 'transport', source: 'outside' },
  label: 'Transport',
  savedAt: '2026-12-01T08:00:00.000Z',
})

describe('expense outbox (F7-07)', () => {
  it('keeps one item per key and survives a broken store', () => {
    const s = memory()
    expect(addToOutbox(s, item('a'))).toBe(true)
    addToOutbox(s, item('a', 20_000))
    addToOutbox(s, item('b'))
    expect(readOutbox(s, ME).map((i) => [i.key, i.body.amount])).toEqual([
      ['a', 20_000],
      ['b', 10_000],
    ])
    removeFromOutbox(s, ME, 'a')
    expect(readOutbox(s, ME).map((i) => i.key)).toEqual(['b'])
    expect(addToOutbox(null, item('c'))).toBe(false)
    const broken: Store = { getItem: () => '{not json', setItem: () => {} }
    expect(readOutbox(broken, ME)).toEqual([])
  })

  it('sends oldest first, keeps a refusal with its message, and stops at the first lost signal', async () => {
    const s = memory()
    for (const k of ['a', 'b', 'c', 'd']) addToOutbox(s, item(k))
    const seen: string[] = []
    const r = await flushOutbox(s, ME, async (i) => {
      seen.push(i.key)
      if (i.key === 'b') return { ok: false, status: 422, error: 'Buka shift dulu' }
      if (i.key === 'c') return { ok: false, status: 0, error: '' }
      return { ok: true }
    })
    expect(seen).toEqual(['a', 'b', 'c'])
    expect(r.sent).toBe(1)
    expect(r.left.map((i) => [i.key, i.error])).toEqual([
      ['b', 'Buka shift dulu'],
      ['c', undefined],
      ['d', undefined],
    ])
    // The refused one is not sent again by itself; after "Coba kirim lagi" it is.
    const again: string[] = []
    await flushOutbox(s, ME, async (i) => (again.push(i.key), { ok: true }))
    expect(again).toEqual(['c', 'd'])
    clearError(s, ME, 'b')
    await flushOutbox(s, ME, async () => ({ ok: true }))
    expect(readOutbox(s, ME)).toEqual([])
  })
  it('lists and sends only the signed-in actor`s items; another login never sends or sees them', async () => {
    const s = memory()
    addToOutbox(s, item('mine', 10_000, ME))
    addToOutbox(s, item('theirs', 20_000, 'actor-2'))
    expect(addToOutbox(s, item('nobody', 1, ''))).toBe(false)
    expect(readOutbox(s, ME).map((i) => i.key)).toEqual(['mine'])
    expect(readOutbox(s, '')).toEqual([])
    const sent: string[] = []
    await flushOutbox(s, ME, async (i) => (sent.push(i.key), { ok: true }))
    expect(sent).toEqual(['mine'])
    // The other actor's item is untouched, and a remove under the wrong actor does nothing.
    removeFromOutbox(s, ME, 'theirs')
    expect(readOutbox(s, 'actor-2').map((i) => i.key)).toEqual(['theirs'])
  })
})
