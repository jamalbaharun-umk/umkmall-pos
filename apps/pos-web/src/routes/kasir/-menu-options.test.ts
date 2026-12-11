import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { restoreCart } from './-cart'
import { asksGroups } from './-menu-options'
import { addEntry, entryKey, lineKey, priceEntries, requestLines, savedLines, setEntryExtras } from './-helpers'
import {
  addButtonText,
  choiceError,
  chosenOptions,
  groupHint,
  groupsOf,
  noteLine,
  optionsLine,
  type MenuGroup,
  type MenuOptions,
} from './-menu-options'

const manis: MenuGroup = {
  id: 'g1',
  name: 'Level manis',
  minSelect: 1,
  maxSelect: 1,
  options: [
    { id: 'o1', name: 'Normal', price: 0, isActive: true },
    { id: 'o2', name: 'Kurang manis', price: 0, isActive: true },
  ],
}
const tambahan: MenuGroup = {
  id: 'g2',
  name: 'Tambahan',
  minSelect: 0,
  maxSelect: 3,
  options: [
    { id: 'o3', name: 'Extra shot', price: 4000, isActive: true },
    { id: 'o4', name: 'Susu oat', price: 5000, isActive: false },
  ],
}
const menu: MenuOptions = { groups: [tambahan, manis], products: { kopi: ['g1', 'g2'] } }
const kopi = { id: 'kopi', name: 'Es Kopi Susu', sellingPrice: 18000, stock: null }

describe('menu options at the till (UMK-2385 design 75)', () => {
  it("lists a product's groups in its own order and words each group", () => {
    expect(groupsOf(menu, 'kopi').map((g) => g.name)).toEqual(['Level manis', 'Tambahan'])
    expect(groupsOf(menu, 'roti')).toEqual([])
    expect(groupHint(manis)).toBe('wajib, pilih 1')
    expect(groupHint(tambahan)).toBe('sampai 3')
  })

  it('asks for a required group first and prices the choice on the button', () => {
    const groups = groupsOf(menu, 'kopi')
    expect(choiceError(groups, [])).toEqual({ groupId: 'g1', text: 'Pilih level manis dulu.' })
    expect(choiceError(groups, ['o1', 'o3'])).toBeNull()
    const chosen = chosenOptions(groups, ['o3', 'o1'])
    expect(optionsLine(chosen)).toBe('Normal, Extra shot')
    expect(addButtonText(18000, chosen)).toBe('Tambah ke keranjang Rp22.000')
    expect(noteLine('  tanpa es ')).toBe('Catatan: tanpa es')
    expect(noteLine('')).toBe('')
  })

  it('keeps the same choice on one line and a different choice or note on its own line', () => {
    const normal = chosenOptions([manis], ['o1'])
    const kurang = chosenOptions([manis], ['o2'])
    let cart = addEntry([], kopi, null, 1, { options: normal })
    cart = addEntry(cart, kopi, null, 1, { options: normal })
    cart = addEntry(cart, kopi, null, 1, { options: kurang })
    cart = addEntry(cart, kopi, null, 1, { options: normal, note: 'tanpa es' })
    expect(cart.map((l) => l.qty)).toEqual([2, 1, 1])
    // A plain line keeps the key it always had (saved carts and discounts still match).
    expect(lineKey('kopi', null)).toBe('kopi:')
    expect(requestLines(cart)).toEqual([
      { productId: 'kopi', qty: 2, options: ['o1'] },
      { productId: 'kopi', qty: 1, options: ['o2'] },
      { productId: 'kopi', qty: 1, options: ['o1'], note: 'tanpa es' },
    ])
    // The estimate before the quote counts the choices.
    expect(priceEntries([addEntry([], kopi, null, 1, { options: chosenOptions([tambahan], ['o3']) })[0]], null)[0].unitPrice).toBe(22000)
  })

  it('joins a line whose new choice matches another line, keeping the order otherwise', () => {
    const normal = chosenOptions([manis], ['o1'])
    const kurang = chosenOptions([manis], ['o2'])
    let cart = addEntry([], kopi, null, 2, { options: normal })
    cart = addEntry(cart, kopi, null, 1, { options: kurang })
    const edited = setEntryExtras(cart, entryKey(cart[0]), { options: normal, note: 'tanpa es' })
    expect(edited.map((l) => [l.qty, l.note ?? null])).toEqual([
      [2, 'tanpa es'],
      [1, null],
    ])
    const joined = setEntryExtras(cart, entryKey(cart[1]), { options: normal })
    expect(joined.map((l) => l.qty)).toEqual([3])
  })

  it('brings options and notes back with a saved cart and drops malformed ones', () => {
    const cart = addEntry([], kopi, null, 1, { options: chosenOptions([manis], ['o1']), note: 'tanpa es' })
    const back = restoreCart({ lines: savedLines(cart), note: '' }, [kopi])
    expect(back.lines[0]).toMatchObject({ options: [{ id: 'o1', name: 'Normal', price: 0 }], note: 'tanpa es' })
    const bad = restoreCart({ lines: [{ productId: 'kopi', qty: 1, options: [{ id: 1 }], note: 7 }], note: '' }, [kopi])
    expect(bad.lines[0]).toEqual({ product: kopi, unit: null, qty: 1 })
  })
})

describe('both tills ask for the choices (design 75)', () => {
  it('the cashier till and the helper till open the options sheet before adding a menu item', () => {
    for (const f of ['index.tsx', '-helper-till.tsx']) {
      const text = readFileSync(join(__dirname, f), 'utf8')
      expect(text, f).toMatch(/<OptionsSheet\b/)
      expect(text, f).toMatch(/if \(groupsFor\(product\)\.length\) setChoosing\(/)
      // Design 77: a paket asks its slots even with Pilihan menu off.
      expect(text, f).toMatch(/asksGroups\(feats\.options, product\)/)
    }
  })
})

describe('a paket at the till (design 77)', () => {
  it('asks its slots even with Pilihan menu off; another menu only while it is on', () => {
    expect(asksGroups(false, { type: 'bundle' })).toBe(true)
    expect(asksGroups(false, { type: 'non_stock' })).toBe(false)
    expect(asksGroups(true, { type: 'non_stock' })).toBe(true)
  })
})
