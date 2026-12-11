import { describe, expect, it } from 'vitest'
import { pair, paperChars, printable, text, wrap } from './slip'

describe('slip layout', () => {
  it('swaps signs a thermal printer cannot print and drops accents', () => {
    expect(printable('2 PCS × Rp5.000 · Kasir: Rená')).toBe('2 PCS x Rp5.000 - Kasir: Rena')
    expect(printable('Es 🧊')).toBe('Es ??')
  })

  it('wraps at spaces and cuts a word longer than the line', () => {
    expect(wrap('Nasi goreng spesial telur', 12)).toEqual(['Nasi goreng', 'spesial', 'telur'])
    expect(wrap('ABCDEFGHIJKLMN', 6)).toEqual(['ABCDEF', 'GHIJKL', 'MN'])
  })

  it('fills a pair to the paper width, the amount on the right', () => {
    const [line] = pair('Total', 'Rp52.000', paperChars(58), true)
    expect(line).toEqual({ t: 'Total                   Rp52.000', b: true })
    expect(line.t).toHaveLength(32)
  })

  it('puts a long label above its amount when both do not fit', () => {
    const lines = pair('Diskon voucher hari kemerdekaan', 'Rp10.000', 20)
    expect(lines.every((l) => l.t.length <= 20)).toBe(true)
    expect(lines.at(-1)!.t.endsWith('Rp10.000')).toBe(true)
  })

  it('gives a double-size line half the characters', () => {
    expect(text('A-014', 32, { a: 'c', s: 2 })).toEqual([{ t: 'A-014', a: 'c', s: 2 }])
    expect(text('BUNGKUS DAN KIRIM KE RUMAH', 32, { s: 2 }).every((l) => l.t.length <= 16)).toBe(true)
  })
})
