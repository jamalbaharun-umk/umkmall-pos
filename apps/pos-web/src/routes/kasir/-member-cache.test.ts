import { describe, expect, it } from 'vitest'
import { keepMembers, searchKept } from './-member-cache'

const memory = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}
const row = (n: number, name = `Pelanggan ${n}`) => ({ id: `id${n}`, name, code: `M${String(n).padStart(4, '0')}` })

describe('kept customers (r8-03)', () => {
  it('finds a kept customer by name or code, and nothing for a phone that never saw one', () => {
    const s = memory()
    keepMembers(s, [row(1, 'Bu Sari'), row(2, 'Pak Budi')])
    expect(searchKept(s, 'sari').map((m) => m.name)).toEqual(['Bu Sari'])
    expect(searchKept(s, 'M0002').map((m) => m.name)).toEqual(['Pak Budi'])
    expect(searchKept(s, '').map((m) => m.name)).toEqual(['Bu Sari', 'Pak Budi'])
    expect(searchKept(memory(), '')).toEqual([])
    expect(searchKept(null, 'x')).toEqual([])
  })
  it('keeps one row per customer and the newest 1000', () => {
    const s = memory()
    keepMembers(s, [row(1, 'Lama')])
    keepMembers(s, [row(1, 'Baru')])
    expect(searchKept(s, 'lama')).toEqual([])
    const many = Array.from({ length: 1020 }, (_, i) => row(i + 10))
    keepMembers(s, many)
    expect(searchKept(s, 'Pelanggan', ).length).toBe(50)
    expect(searchKept(s, 'M0010')).toEqual([])
    expect(searchKept(s, 'M1029').length).toBe(1)
  })
})
