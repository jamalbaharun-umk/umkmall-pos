import { describe, expect, it } from 'vitest'
import { newIngredientErrors, packBaseQty, priceSavedOf, packBody, packUnitOf, packUnitsFor, perBaseText, validatePack } from './-pack'

const units = packUnitsFor('gram')
const kg = units.find((u) => u.value === 'kg')!
const gram = units.find((u) => u.value === 'base')!

describe('ingredient package price (R8 a7)', () => {
  it('offers kg and ons for grams, liter for ml, and only the own unit otherwise', () => {
    expect(units.map((u) => u.label)).toEqual(['kg', 'ons', 'gram'])
    expect(packUnitsFor('ML').map((u) => u.label)).toEqual(['liter', 'ML'])
    expect(packUnitsFor('butir').map((u) => u.label)).toEqual(['butir'])
    expect(packUnitsFor('').map((u) => u.label)).toEqual(['satuan'])
  })

  it('turns Rp15.000 for 1 kg into Rp15.000 per 1.000 gram, not per gram', () => {
    expect(packBody('15.000', '1', kg)).toEqual({ cost: 15000, perQty: 1000 })
    expect(perBaseText('15.000', '1', kg, 'gram')).toBe('= Rp15 per gram')
    expect(packBody('15.000', '1000', gram)).toEqual({ cost: 15000, perQty: 1000 })
  })

  it('takes half a kilo and shows a price under Rp1 with its decimals', () => {
    expect(packBaseQty('0,5', 1000)).toBe(500)
    expect(packBaseQty('1.25', 1000)).toBe(1250)
    expect(packBaseQty('0,0005', 1000)).toBeNull()
    expect(packBaseQty('1,5', 1)).toBeNull()
    expect(perBaseText('1.500', '1', kg, 'gram')).toBe('= Rp1,5 per gram')
    expect(perBaseText('', '1', kg, 'gram')).toBeNull()
  })

  it('never fills the package size in by itself: an empty size is refused', () => {
    expect(validatePack('15.000', '', kg, 'gram')).toEqual({ perQty: 'Isi kemasan wajib diisi' })
    expect(validatePack('', '1', kg, 'gram')).toEqual({ cost: 'Harga kemasan wajib diisi' })
    expect(validatePack('15.000', '0', gram, 'gram').perQty).toBe('Isi kemasan harus bilangan bulat lebih dari 0')
    expect(validatePack('15.000', '0,0001', kg, 'gram').perQty).toContain('paling kecil 1 gram')
    expect(validatePack('15.000', '1', kg, 'gram')).toEqual({})
  })

  it('shows a saved size in the largest unit that fits', () => {
    expect(packUnitOf(1000, units).label).toBe('kg')
    expect(packUnitOf(500, units).label).toBe('ons')
    expect(packUnitOf(250, units).label).toBe('gram')
  })
})

describe('newIngredientErrors (R8 a7)', () => {
  it('needs a name and a unit', () => {
    expect(newIngredientErrors(' ', 'gram')).toEqual({ name: 'Nama bahan wajib diisi' })
    expect(newIngredientErrors('Tepung', '')).toEqual({ unit: 'Pilih satuan' })
    expect(newIngredientErrors('Tepung', 'gram')).toEqual({})
  })
})

describe('counted ingredients (R8 a7)', () => {
  it('prices eggs per butir and noodles per bungkus from the package they come in', () => {
    const butir = packUnitsFor('butir')[0]
    expect(packBody('60.000', '30', butir)).toEqual({ cost: 60000, perQty: 30 })
    expect(perBaseText('60.000', '30', butir, 'butir')).toBe('= Rp2.000 per butir')
    expect(perBaseText('110.000', '40', packUnitsFor('bungkus')[0], 'bungkus')).toBe('= Rp2.750 per bungkus')
    expect(validatePack('60.000', '0,5', butir, 'butir').perQty).toBe('Isi kemasan harus bilangan bulat lebih dari 0')
  })
})

describe('priceSavedOf (PR 209 review)', () => {
  it('flags a new ingredient whose exact price call failed', () => {
    expect(priceSavedOf(null)).toBe(true)
    expect(priceSavedOf({ ok: true, res: { ok: true } })).toBe(true)
    expect(priceSavedOf({ ok: false })).toBe(false)
  })
})
