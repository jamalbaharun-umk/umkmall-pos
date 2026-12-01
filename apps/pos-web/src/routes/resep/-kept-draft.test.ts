import { describe, expect, it } from 'vitest'
import { scopedStore } from '../../lib/scoped-store'
import { dropDraft, keepDraft, keptDraft, RECIPE_DRAFT_KEY } from './-kept-draft'
import { emptyDraft } from './-recipe'

const memory = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }
}

describe('a recipe saved without signal stays on the phone (R9 a7-05)', () => {
  it('keeps, restores and forgets the form per recipe', () => {
    const s = memory()
    const d = { ...emptyDraft(), productId: 'p1', yieldQty: '12' }
    expect(keepDraft(s, 'new', d, new Date('2026-12-01T05:00:00Z'))).toBe(true)
    expect(keepDraft(s, 'r9', { ...d, note: 'Ubah' })).toBe(true)
    expect(keptDraft(s, 'new')).toEqual({ draft: d, savedAt: '2026-12-01T05:00:00.000Z' })
    expect(keptDraft(s, 'r9')?.draft.note).toBe('Ubah')
    dropDraft(s, 'new')
    expect(keptDraft(s, 'new')).toBeNull()
    expect(keptDraft(s, 'r9')).not.toBeNull()
  })

  it('is kept per signed-in actor, so another login on the phone never sees it', () => {
    const s = memory()
    keepDraft(scopedStore(s, 'owner-a'), 'new', emptyDraft())
    expect(keptDraft(scopedStore(s, 'owner-a'), 'new')).not.toBeNull()
    expect(keptDraft(scopedStore(s, 'owner-b'), 'new')).toBeNull()
    expect([...s.m.keys()]).toEqual([`${RECIPE_DRAFT_KEY}::owner-a`])
  })

  it('says it could not keep it without storage, and ignores broken or foreign data', () => {
    expect(keepDraft(null, 'new', emptyDraft())).toBe(false)
    expect(keepDraft(scopedStore(memory(), ''), 'new', emptyDraft())).toBe(false)
    const s = memory()
    s.setItem(RECIPE_DRAFT_KEY, '{not json')
    expect(keptDraft(s, 'new')).toBeNull()
    s.setItem(RECIPE_DRAFT_KEY, JSON.stringify({ new: { savedAt: 'x', draft: { productId: 1 } } }))
    expect(keptDraft(s, 'new')).toBeNull()
  })
})
