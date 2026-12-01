import { describe, expect, it } from 'vitest'
import { CHART_LABEL_TWO_LINES, rankedNames } from './chart-names'

describe('a8-13: chart labels that would be cut', () => {
  it('keeps short names on the bars and lists nothing', () => {
    expect(rankedNames(['Es teh', 'Kopi'])).toEqual({ labels: ['Es teh', 'Kopi'], legend: null })
  })
  it('labels the bars by rank and lists every full name when one is too long', () => {
    expect(rankedNames(['Air Mineral 600 ml', 'Kopi'])).toEqual({
      labels: ['1', '2'],
      legend: ['Air Mineral 600 ml', 'Kopi'],
    })
  })
})

describe('names that fit two lines stay on their bars (R10 a8-04)', () => {
  it('keeps a name up to 28 characters and ranks only longer ones', () => {
    expect(rankedNames(['Air Mineral Botol 600 ml', 'Kopi'], CHART_LABEL_TWO_LINES).legend).toBeNull()
    expect(rankedNames(['Kaos Polos Katun Hitam Lengan Panjang XL', 'Kopi'], CHART_LABEL_TWO_LINES).labels).toEqual(['1', '2'])
  })
})
