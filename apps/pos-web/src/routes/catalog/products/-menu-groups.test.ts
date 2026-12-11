import { describe, expect, it } from 'vitest'
import {
  attachable,
  emptyGroupForm,
  formOf,
  groupInput,
  groupRule,
  groupsOfProduct,
  otherUsers,
  rowErrors,
  type GroupForm,
  type OptionGroups,
} from './-menu-groups'

const MANIS = { id: 'g1', name: 'Level manis', minSelect: 1, maxSelect: 1, options: [
  { id: 'o1', name: 'Normal', price: 0, isActive: true },
  { id: 'o2', name: 'Kurang manis', price: 0, isActive: true },
] }
const TAMBAHAN = { id: 'g2', name: 'Tambahan', minSelect: 0, maxSelect: 3, options: [
  { id: 'o3', name: 'Extra shot', price: 4000, isActive: true },
  { id: 'o4', name: 'Susu oat', price: 5000, isActive: false, productId: 'p9', productQty: 30 },
  { id: 'o5', name: 'Boba', price: 3000, isActive: true },
] }
const ALL: OptionGroups = { groups: [MANIS, TAMBAHAN], products: { kopi: ['g2', 'g1'], teh: ['g1'] } }

const form = (f: Partial<GroupForm>): GroupForm => ({ ...emptyGroupForm(), ...f })
const row = (name: string, price = '', extra = {}) => ({ key: name || Math.random().toString(), name, price, soldOut: false, ...extra })

describe('menu groups on the product page (design 75, screens 1 and 2)', () => {
  it('words a group the way the design does', () => {
    expect(groupRule(MANIS)).toBe('Pilih 1, wajib')
    expect(groupRule(TAMBAHAN)).toBe('Pilih 0 sampai 3')
    expect(groupRule({ minSelect: 1, maxSelect: 3 })).toBe('Pilih 1 sampai 3, wajib')
    expect(groupRule({ minSelect: 0, maxSelect: 1 })).toBe('Pilih 0 sampai 1')
  })

  it('lists a product groups in its own order, the ones it can attach, and who else uses a group', () => {
    expect(groupsOfProduct(ALL, 'kopi').map((g) => g.name)).toEqual(['Tambahan', 'Level manis'])
    expect(groupsOfProduct(ALL, 'roti')).toEqual([])
    expect(attachable(ALL, 'teh').map((g) => g.id)).toEqual(['g2'])
    expect(otherUsers(ALL, 'g1', 'kopi')).toBe(1)
    expect(otherUsers(ALL, 'g2', 'kopi')).toBe(0)
  })

  it('round-trips a group: sold-out, price and the ingredient an option uses are kept', () => {
    const f = formOf(TAMBAHAN)
    expect(f).toMatchObject({ name: 'Tambahan', required: false, max: '3' })
    expect(f.options[1]).toMatchObject({ name: 'Susu oat', price: '5.000', soldOut: true })
    const r = groupInput(f)
    expect(r.ok && r.input).toEqual({
      name: 'Tambahan',
      minSelect: 0,
      maxSelect: 3,
      options: [
        { id: 'o3', name: 'Extra shot', price: 4000, isActive: true },
        { id: 'o4', name: 'Susu oat', price: 5000, isActive: false, productId: 'p9', productQty: 30 },
        { id: 'o5', name: 'Boba', price: 3000, isActive: true },
      ],
    })
  })

  it('"Wajib dipilih" asks for one choice; blank rows are dropped; an empty price is Rp0', () => {
    const r = groupInput(form({ name: ' Level pedas ', required: true, max: '1', options: [row('Level 0'), row(''), row('Level 5', '1rb')] }))
    expect(r.ok && r.input).toEqual({
      name: 'Level pedas',
      minSelect: 1,
      maxSelect: 1,
      options: [
        { name: 'Level 0', price: 0, isActive: true },
        { name: 'Level 5', price: 1000, isActive: true },
      ],
    })
  })

  it('refuses what pos-api would refuse, in words, by field', () => {
    const none = groupInput(form({ name: '', options: [row('')] }))
    expect(!none.ok && none.errors).toEqual({ name: 'Isi nama grup, contoh: Level manis', options: 'Tambah minimal satu pilihan' })

    const f = form({ name: 'Topping', max: '4', options: [row('Bakso', '4000'), row('bakso', '2,5'), row('', '3000')] })
    const bad = groupInput(f)
    expect(!bad.ok && bad.errors).toEqual({
      'options.1.name': 'Nama pilihan tidak boleh sama',
      'options.1.price': 'Rupiah tidak memakai pecahan. Contoh: 20.000 atau 1,5jt',
      'options.2.name': 'Isi nama pilihan',
      max: 'Paling banyak 3, sesuai jumlah pilihan',
    })
    expect(!bad.ok && rowErrors(f, bad.errors)).toEqual({
      bakso: { name: 'Nama pilihan tidak boleh sama', price: 'Rupiah tidak memakai pecahan. Contoh: 20.000 atau 1,5jt' },
      [f.options[2].key]: { name: 'Isi nama pilihan', price: undefined },
    })

    const zero = groupInput(form({ name: 'Topping', max: '0', options: [row('Bakso')] }))
    expect(!zero.ok && zero.errors).toEqual({ max: 'Isi angka 1 atau lebih' })
  })
})
