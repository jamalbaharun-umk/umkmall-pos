import { describe, expect, it } from 'vitest'
import { rankedNames } from './chart-names'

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
