import { describe, expect, it } from 'vitest'
import { currentReport } from './-report-links'

describe('report dropdown on a phone (R10 a8-06)', () => {
  it('names the report of the path, never a report whose name only starts the same', () => {
    expect(currentReport('/laporan')).toBe('/laporan')
    expect(currentReport('/laporan/penjualan')).toBe('/laporan/penjualan')
    expect(currentReport('/laporan/penjualan-pengeluaran')).toBe('/laporan/penjualan-pengeluaran?scale=day&metric=both')
    expect(currentReport('/laporan/kasbon/abc')).toBe('/laporan/kasbon')
  })
})
