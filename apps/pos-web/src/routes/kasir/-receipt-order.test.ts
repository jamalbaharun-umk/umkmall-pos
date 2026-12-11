import { describe, expect, it } from 'vitest'
import { lineExtras, receiptOrderType } from './-receipt-order'

describe('receipt order type', () => {
  it('prints the type in capitals, with the ojol app', () => {
    expect(receiptOrderType({ orderType: 'takeaway' })).toBe('BUNGKUS')
    expect(receiptOrderType({ orderType: 'dine_in' })).toBe('MAKAN DI SINI')
    expect(receiptOrderType({ orderType: 'ojol', ojolApp: 'gofood' })).toBe('OJOL, GOFOOD')
  })
  it('prints nothing for a sale without an order type', () => {
    expect(receiptOrderType({})).toBe('')
    expect(receiptOrderType({ orderType: null })).toBe('')
  })
})

describe('line extras', () => {
  it('lists paket items, options and the note in that order', () => {
    expect(
      lineExtras({
        items: [{ name: 'Nasi putih', qty: 1 }, { name: 'Es teh', qty: 2 }],
        options: [{ name: 'Level 3', price: 0 }, { name: 'Keju', price: 3000 }],
        note: ' tanpa bawang ',
      }),
    ).toEqual([
      { text: 'Nasi putih' },
      { text: '2x Es teh' },
      { text: '+ Level 3' },
      { text: '+ Keju', price: 3000 },
      { text: 'Catatan: tanpa bawang' },
    ])
  })
  it('is empty for a plain line', () => {
    expect(lineExtras({})).toEqual([])
    expect(lineExtras({ options: [], note: '  ' })).toEqual([])
  })
})
