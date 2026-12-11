import { describe, expect, it } from 'vitest'
import { isSlot, itemsInput, slotFormOf, slotInput, slotSummary } from './-paket'

const group = (options: { name: string; price: number; productId?: string | null }[]) => ({
  id: 'g1',
  name: 'Pilih minuman',
  minSelect: 1,
  maxSelect: 1,
  options: options.map((o, i) => ({ id: `o${i}`, isActive: true, ...o })),
})

describe('paket fixed items', () => {
  it('sends each item with its quantity', () => {
    expect(itemsInput([{ productId: 'a', name: 'Nasi', qty: '1' }, { productId: 'b', name: 'Ayam', qty: '2' }])).toEqual({
      ok: true,
      items: [{ productId: 'a', qty: 1 }, { productId: 'b', qty: 2 }],
    })
  })
  it('names a bad quantity on its row', () => {
    expect(itemsInput([{ productId: 'a', name: 'Nasi', qty: '0' }])).toEqual({ ok: false, errors: { 'items.0.qty': 'Jumlah minimal 1' } })
    expect(itemsInput([{ productId: 'a', name: 'Nasi', qty: '1,5' }])).toEqual({ ok: false, errors: { 'items.0.qty': 'Jumlah minimal 1' } })
  })
})

describe('paket slots', () => {
  it('asks for exactly one choice, each naming its menu item', () => {
    const r = slotInput({
      name: ' Pilih minuman ',
      choices: [
        { productId: 'p1', name: 'Es teh', price: '' },
        { productId: 'p2', name: 'Es jeruk', price: '2.000' },
      ],
    })
    expect(r).toEqual({
      ok: true,
      input: {
        name: 'Pilih minuman',
        minSelect: 1,
        maxSelect: 1,
        options: [
          { name: 'Es teh', price: 0, isActive: true, productId: 'p1', productQty: 1 },
          { name: 'Es jeruk', price: 2000, isActive: true, productId: 'p2', productQty: 1 },
        ],
      },
    })
  })
  it('needs a name, two choices and no menu twice', () => {
    expect(slotInput({ name: '', choices: [{ productId: 'p1', name: 'Es teh', price: '' }] })).toEqual({
      ok: false,
      errors: { name: 'Isi nama slot, contoh: Pilih minuman', options: 'Isi minimal dua pilihan di tiap slot.' },
    })
    const twice = slotInput({ name: 'Minum', choices: [{ productId: 'p1', name: 'Es teh', price: '' }, { productId: 'p1', name: 'Es teh', price: '' }] })
    expect(twice).toEqual({ ok: false, errors: { options: 'Satu menu cukup sekali di slot ini.' } })
  })
  it('knows a slot from a plain group and words it', () => {
    const slot = group([{ name: 'Es teh', price: 0, productId: 'p1' }, { name: 'Es jeruk', price: 2000, productId: 'p2' }])
    expect(isSlot(slot)).toBe(true)
    expect(isSlot(group([{ name: 'Pedas', price: 0 }]))).toBe(false)
    expect(slotSummary(slot)).toBe('Es teh, Es jeruk +Rp2.000')
    expect(slotFormOf(slot).choices[1]).toEqual({ productId: 'p2', name: 'Es jeruk', price: '2.000' })
  })
})
