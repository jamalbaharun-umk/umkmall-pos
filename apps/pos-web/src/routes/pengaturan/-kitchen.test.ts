import { describe, expect, it } from 'vitest'
import { categoriesText, categoryChoices, stationErrors, unroutedText } from './-kitchen'

const all = {
  stations: [
    { id: 's1', name: 'Dapur', categories: [{ id: 'c1', name: 'Makanan' }] },
    { id: 's2', name: 'Bar', categories: [{ id: 'c2', name: 'Minuman' }] },
  ],
  unroutedCategories: [{ id: 'c3', name: 'Camilan' }],
}

describe('kitchen stations', () => {
  it('lists every category once, naming the other station that holds it', () => {
    expect(categoryChoices(all, 's1')).toEqual([
      { id: 'c3', name: 'Camilan', takenBy: null },
      { id: 'c1', name: 'Makanan', takenBy: null },
      { id: 'c2', name: 'Minuman', takenBy: 'Bar' },
    ])
    expect(categoryChoices(all, null).find((c) => c.id === 'c1')?.takenBy).toBe('Dapur')
  })
  it('names the categories of a station, or says there are none', () => {
    expect(categoriesText(all.stations[0])).toBe('Makanan')
    expect(categoriesText({ id: 'x', name: 'Grill', categories: [] })).toBe('Belum ada kategori')
  })
  it('checks the name like pos-api does', () => {
    expect(stationErrors('  ', [])).toEqual({ name: 'Nama station wajib diisi' })
    expect(stationErrors('x'.repeat(31), [])).toEqual({ name: 'Maksimal 30 karakter' })
    expect(stationErrors('dapur ', ['Dapur'])).toEqual({ name: 'Nama station sudah dipakai' })
    expect(stationErrors('Grill', ['Dapur'])).toEqual({})
  })
  it('says which categories print on no ticket', () => {
    expect(unroutedText([])).toBeNull()
    expect(unroutedText([{ id: 'a', name: 'Snack' }])).toBe('Kategori Snack belum masuk station, jadi tidak tercetak di tiket mana pun.')
    expect(unroutedText([{ id: 'a', name: 'Snack' }, { id: 'b', name: 'Sambal' }, { id: 'c', name: 'Es' }])).toBe(
      'Kategori Snack, Sambal dan Es belum masuk station, jadi tidak tercetak di tiket mana pun.',
    )
  })
})
