import { describe, expect, it } from 'vitest'
import { restoreCart } from './-cart'

describe('open bill restore', () => {
  const products = [
    { id: 'a', name: 'Es Teh', sellingPrice: 3500, stock: null },
    { id: 'b', name: 'Kopi', sellingPrice: 5000, stock: null, units: [{ name: 'Dus', unitQty: 24, price: 100000 }] },
  ]
  it('matches saved lines to current products and keeps the note', () => {
    const r = restoreCart({ lines: [{ productId: 'b', qty: 2 }], note: 'tanpa gula' }, products)
    expect(r).toEqual({ lines: [{ product: products[1], unit: null, qty: 2 }], note: 'tanpa gula', discounts: {}, buyerSource: null })
  })
  it('drops products no longer on sale and bad quantities; survives garbage', () => {
    const r = restoreCart(
      {
        lines: [
          { productId: 'x', qty: 1 },
          { productId: 'a', qty: 0 },
          { productId: 'a', qty: 1.5 },
          { productId: 'b', qty: 3 },
        ],
      },
      products,
    )
    expect(r.lines).toEqual([{ product: products[1], unit: null, qty: 3 }])
    expect(restoreCart(null, products)).toEqual({ lines: [], note: '', discounts: {}, buyerSource: null })
    expect(restoreCart('junk', products)).toEqual({ lines: [], note: '', discounts: {}, buyerSource: null })
  })
  it('keeps a unit the product still has (any case, spelled as the product does) and drops one it lost', () => {
    const r = restoreCart(
      {
        lines: [
          { productId: 'b', qty: 1, unit: 'dus' },
          { productId: 'b', qty: 2, unit: 'karton' },
          { productId: 'a', qty: 1, unit: 'dus' },
        ],
      },
      products,
    )
    expect(r.lines).toEqual([{ product: products[1], unit: 'Dus', qty: 1 }])
  })
  it('keeps pcs and dus of one product as two lines, and drops a repeated pair', () => {
    const r = restoreCart(
      {
        lines: [
          { productId: 'b', qty: 12 },
          { productId: 'b', qty: 1, unit: 'Dus' },
          { productId: 'b', qty: 5, unit: 'DUS' },
        ],
      },
      products,
    )
    expect(r.lines.map((l) => [l.unit, l.qty])).toEqual([
      [null, 12],
      ['Dus', 1],
    ])
  })
  it('UMK-1990: keeps the discount of a restored line (kind and value only); drops bad ones and those of dropped lines', () => {
    const r = restoreCart(
      {
        lines: [
          { productId: 'a', qty: 4 },
          { productId: 'b', qty: 1, unit: 'dus' },
        ],
        discounts: {
          'a:': { kind: 'percent', value: 40, approval: { id: 'x', maxBps: 4000, approverName: 'Rina' } },
          'b:dus': { kind: 'percent', value: 100 },
          'x:': { kind: 'amount', value: 500 },
        },
      },
      products,
    )
    expect(r.discounts).toEqual({ 'a:': { kind: 'percent', value: 40 } })
  })
  it('keeps a manual price (ruling 2026-11-26) of any whole rupiah from Rp1; drops Rp0 and an unknown kind', () => {
    const r = restoreCart(
      {
        lines: [
          { productId: 'a', qty: 4 },
          { productId: 'b', qty: 1, unit: 'dus' },
        ],
        discounts: { 'a:': { kind: 'price', value: 3500 }, 'b:dus': { kind: 'price', value: 0 } },
      },
      products,
    )
    expect(r.discounts).toEqual({ 'a:': { kind: 'price', value: 3500 } })
    const odd = restoreCart({ lines: [{ productId: 'a', qty: 1 }], discounts: { 'a:': { kind: 'gratis', value: 1 } } }, products)
    expect(odd.discounts).toEqual({})
  })

  it('keeps the buyer source with its lines after a reload, never without a line (g68b-01, g68b-03)', () => {
    const one = [{ productId: 'a', qty: 1 }]
    expect(restoreCart({ lines: one, note: '', buyerSource: 'instagram' }, products).buyerSource).toBe('instagram')
    expect(restoreCart({ lines: [], note: '', buyerSource: 'instagram' }, products).buyerSource).toBeNull()
    expect(restoreCart({ lines: one, note: '', buyerSource: 'radio' }, products).buyerSource).toBeNull()
  })
})
