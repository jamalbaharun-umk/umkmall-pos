import { describe, expect, it } from 'vitest'
import { filterStaff } from './-picker'

describe('filterStaff', () => {
  const staff = [{ name: 'Siti Aminah' }, { name: 'Budi Santoso' }, { name: 'Ani' }]

  it('keeps everyone for an empty search', () => {
    expect(filterStaff(staff, '  ')).toEqual(staff)
  })

  it('matches every word, in any case and order', () => {
    expect(filterStaff(staff, 'AMINAH siti').map((s) => s.name)).toEqual(['Siti Aminah'])
    expect(filterStaff(staff, 'an').map((s) => s.name)).toEqual(['Budi Santoso', 'Ani'])
    expect(filterStaff(staff, 'budi x')).toEqual([])
  })
})

import { recentCashierIds, recentFirst, rememberCashier } from './-picker'

describe('recent cashiers', () => {
  const map = new Map<string, string>()
  const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) }
  it('lists the last cashiers first and keeps the rest in order', () => {
    const staff = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]
    rememberCashier(store, 'c')
    rememberCashier(store, 'd')
    rememberCashier(store, 'c')
    expect(recentCashierIds(store)).toEqual(['c', 'd'])
    expect(recentFirst(staff, recentCashierIds(store)).map((s) => s.id)).toEqual(['c', 'd', 'a', 'b'])
    expect(recentFirst(staff, []).map((s) => s.id)).toEqual(['a', 'b', 'c', 'd'])
  })
  it('survives no storage and bad data', () => {
    expect(recentCashierIds(null)).toEqual([])
    map.set('pos.recent-cashiers.v1', '{oops')
    expect(recentCashierIds(store)).toEqual([])
    expect(() => rememberCashier(null, 'x')).not.toThrow()
  })
})
