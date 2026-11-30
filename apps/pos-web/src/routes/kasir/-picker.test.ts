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
