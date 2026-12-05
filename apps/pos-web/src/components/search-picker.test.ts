import { describe, expect, it } from 'vitest'
import { pickerOptions, searchRows } from './search-picker'

const umum = { id: 'c1', name: 'Umum (dibuat otomatis)' }
const all = { id: '', name: 'Semua kategori' }
const minuman = { id: 'c2', name: 'Minuman' }

describe('pickerOptions', () => {
  it('offers the fixed choices and the chosen value before anything is typed', () => {
    expect(pickerOptions({ lead: [all], results: [minuman], picked: umum, query: '' }).map((o) => o.label)).toEqual([
      'Umum (dibuat otomatis)',
      'Semua kategori',
      'Minuman',
    ])
  })

  it('a search that found nothing shows nothing, so the empty or error message shows (g67j-01)', () => {
    expect(pickerOptions({ lead: [all], results: [], picked: umum, query: 'zzqq' })).toEqual([])
  })

  it('keeps the chosen value and a fixed choice while their names hold the search', () => {
    expect(pickerOptions({ lead: [all], results: [], picked: umum, query: 'UMUM' }).map((o) => o.value)).toEqual(['c1'])
    expect(pickerOptions({ lead: [all], results: [minuman], query: 'semua' }).map((o) => o.value)).toEqual(['', 'c2'])
  })

  it('never lists the chosen value twice', () => {
    expect(pickerOptions({ lead: [], results: [umum], picked: umum, query: 'umum' })).toHaveLength(1)
  })
})

describe('searchRows', () => {
  it('keeps a list of rows', () => {
    expect(searchRows([minuman])).toEqual([minuman])
    expect(searchRows([])).toEqual([])
  })

  it('refuses anything else, so the picker says "Gagal memuat" instead of breaking the page (g67k-01)', () => {
    for (const bad of [{}, undefined, null, 'x', { data: [] }, [null], [{ id: 1, name: 'x' }], [{ id: 'a' }]]) expect(searchRows(bad)).toBeUndefined()
  })
})
