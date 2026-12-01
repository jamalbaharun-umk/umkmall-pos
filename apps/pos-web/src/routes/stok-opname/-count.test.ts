import { describe, expect, it } from 'vitest'
import { blankLine, countedLines, fillLines, lineOf, skippedCount, systemText } from './-count'

const p = (id: string, stock: number | null = 5) => ({ id, name: id, sku: `S-${id}`, stock, unit: 'PCS' })

describe('stock count list (a6-08)', () => {
  it('fills a category with blank counts, replacing the empty starter line and keeping what is there', () => {
    expect(fillLines([blankLine()], [p('a'), p('b')])).toEqual([blankLine('a'), blankLine('b')])
    const typed = [{ productId: 'a', countedQty: '3', reason: '' }]
    expect(fillLines(typed, [p('a'), p('b')])).toEqual([typed[0], blankLine('b')])
  })

  it('skips a listed product left blank, and saves a counted zero', () => {
    const lines = [
      { productId: 'a', countedQty: '0', reason: '' },
      blankLine('b'),
      { productId: 'c', countedQty: ' 7 ', reason: '' },
    ]
    expect(countedLines(lines).map((l) => l.productId)).toEqual(['a', 'c'])
    expect(skippedCount(lines)).toBe(1)
  })

  it('finds the line of a scanned product and shows what the POS holds', () => {
    expect(lineOf([blankLine('a'), blankLine('b')], 'b')).toBe(1)
    expect(lineOf([blankLine('a')], 'z')).toBe(-1)
    expect(systemText(p('a', 1200))).toBe('Di sistem: 1.200 PCS')
    expect(systemText(p('a', null))).toBeNull()
    expect(systemText(undefined)).toBeNull()
  })
})
