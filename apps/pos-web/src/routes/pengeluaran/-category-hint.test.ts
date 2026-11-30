import { describe, expect, it } from 'vitest'
import { categoryHint } from './-category-hint'

describe('categoryHint (F7-01)', () => {
  it('says market shopping counts in Untung rugi and points stocked goods to Pembelian', () => {
    expect(categoryHint('belanja_bahan')).toContain('Untung rugi')
    expect(categoryHint('belanja_bahan')).toContain('Pembelian')
  })
  it('says a supplier payment does not lower the profit and names the other category', () => {
    expect(categoryHint('bayar_pemasok')).toContain('Belanja pasar/bahan')
  })
  it('says nothing for the other categories', () => {
    expect(categoryHint('sewa')).toBeNull()
  })
})
