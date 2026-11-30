import { describe, expect, it } from 'vitest'
import {
  addOption,
  comboKey,
  combos,
  countLine,
  fillAll,
  newDraft,
  optionErrors,
  optionOpen,
  requestBody,
  rowOf,
  takenKeys,
  type Pickable,
} from './-variants'

const kaos = () => ({
  ...newDraft('d1', { name: 'Kaos Polos', categoryId: 'c1' }),
  sizes: ['S', 'M', 'L', 'XL'],
  colors: ['Hitam', 'Putih'],
})

describe('variant options', () => {
  it('counts the design example: the line, the rows and the products are the same number', () => {
    const d = kaos()
    expect(countLine(d.sizes, d.colors)).toBe('Ukuran 4 × Warna 2 = 8 kombinasi')
    expect(combos(d.sizes, d.colors).map((c) => c.label).slice(0, 2)).toEqual(['Hitam · S', 'Hitam · M'])
    expect(countLine(['S', 'M'], [])).toBe('Ukuran 2 = 2 kombinasi')
    expect(countLine([], [])).toBe('Tambah ukuran atau warna dulu')
  })

  it('adds a chip once, ignoring case, and refuses an empty one', () => {
    expect(addOption(['S'], ' xl ', 'Ukuran')).toEqual({ list: ['S', 'xl'] })
    expect(addOption(['S'], 's', 'Ukuran')).toEqual({ error: 's sudah ada' })
    expect(addOption([], '  ', 'Warna')).toEqual({ error: 'Ketik warna dulu' })
  })

  it('asks for a name, a category and at least one option, and stops at 100 combinations', () => {
    expect(optionErrors(newDraft('x'))).toMatchObject({ name: expect.any(String), categoryId: 'Pilih kategori', sizes: expect.any(String) })
    const big = { ...kaos(), sizes: Array.from({ length: 11 }, (_, i) => `U${i}`), colors: Array.from({ length: 10 }, (_, i) => `W${i}`) }
    expect(optionErrors(big).sizes).toContain('110')
    expect(optionErrors(kaos())).toEqual({})
  })
})

describe('prices and stock', () => {
  it('"Harga semua" fills every row and the rows added later; one row can differ', () => {
    let d = fillAll(kaos(), 'price', '65.000')
    d = { ...d, rows: { ...d.rows, [comboKey('M', 'Putih')]: { price: '70rb', stock: '0' } } }
    d = { ...d, sizes: [...d.sizes, 'XXL'] }
    expect(rowOf(d, comboKey('XXL', 'Hitam')).price).toBe('65.000')
    const r = requestBody(d)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.body.variants).toHaveLength(10)
    expect(r.body.variants.find((v) => v.size === 'M' && v.color === 'Putih')).toEqual({
      size: 'M',
      color: 'Putih',
      sellingPrice: 70_000,
      stock: 0,
    })
  })

  it('names the first row without a price, or with a price under the cost', () => {
    const d = kaos()
    expect(requestBody(d)).toMatchObject({ ok: false, error: 'Hitam · S: isi harga jual' })
    const cheap = { ...fillAll(d, 'price', '10.000'), cost: '20rb' }
    expect(requestBody(cheap)).toMatchObject({ ok: false, error: 'Hitam · S: harga jual di bawah harga modal' })
    const badStock = fillAll(fillAll(d, 'price', '10.000'), 'stock', '1,5')
    expect(requestBody(badStock)).toMatchObject({ ok: false, error: 'Hitam · S: stok harus angka bulat' })
  })
})

describe('the till picker', () => {
  const v = (size: string, color: string, stock: number): Pickable => ({
    id: `${size}${color}`,
    stock,
    lowStockThreshold: 5,
    variantSize: size,
    variantColor: color,
  })
  const byKey = new Map([v('S', 'Hitam', 10), v('M', 'Hitam', 0), v('S', 'Putih', 0), v('M', 'Putih', 0)].map((p) => [comboKey(p.variantSize, p.variantColor), p]))

  it('greys out an option whose variants are all out, given what is chosen', () => {
    expect(optionOpen(byKey, 'size', 'M', undefined, ['Hitam', 'Putih'])).toBe(false)
    expect(optionOpen(byKey, 'size', 'S', 'Putih', ['Hitam', 'Putih'])).toBe(false)
    expect(optionOpen(byKey, 'size', 'S', 'Hitam', ['Hitam', 'Putih'])).toBe(true)
    expect(optionOpen(byKey, 'color', 'Putih', undefined, ['S', 'M'])).toBe(false)
  })
})

describe('adding options to a saved product', () => {
  it('never asks again for a combination the owner deleted', () => {
    const group = {
      sizes: ['S', 'M'],
      colors: ['Hitam', 'Putih'],
      variants: [
        { size: 'S', color: 'Hitam' },
        { size: 'M', color: 'Hitam' },
        { size: 'M', color: 'Putih' },
      ],
    }
    const taken = takenKeys(group)
    const fresh = combos(['S', 'M', 'L'], group.colors).filter((c) => !taken.has(c.key))
    expect(fresh.map((c) => c.label)).toEqual(['Hitam · L', 'Putih · L'])
  })
})
