import { describe, expect, it } from 'vitest'
import { cashDifference, cashRounding, hasRounding, discountError, numpadEdit, parseRupiah, qtyError, quickAmounts, taxOf } from './-money'

describe('cashier money helpers', () => {
  it('quick amounts: exact, then the next round notes', () => {
    expect(quickAmounts(15_000)).toEqual([15_000, 20_000, 50_000, 100_000])
    expect(quickAmounts(12_500)).toEqual([12_500, 15_000, 20_000, 50_000, 100_000])
    expect(quickAmounts(100_000)).toEqual([100_000])
  })
  it('tax matches pos-api: half up on the taxable amount', () => {
    expect(taxOf(10_000, 1000)).toBe(1000)
    expect(taxOf(5, 1000)).toBe(1) // 0.5 → 1
    expect(taxOf(4, 1000)).toBe(0)
  })
  it('parses typed rupiah', () => {
    expect(parseRupiah('20.000')).toBe(20_000)
    expect(parseRupiah(' 5000 ')).toBe(5000)
    expect(parseRupiah('1.250.000')).toBe(1_250_000)
    expect(Number.isNaN(parseRupiah('5,5'))).toBe(true)
    expect(Number.isNaN(parseRupiah('1.5'))).toBe(true) // not 15
    expect(Number.isNaN(parseRupiah('2.00'))).toBe(true)
    expect(Number.isNaN(parseRupiah('20.0000'))).toBe(true)
    expect(Number.isNaN(parseRupiah(''))).toBe(true)
    // Design 50: the same shorthands as every money field.
    expect(parseRupiah('20rb')).toBe(20_000)
    expect(parseRupiah('1,5jt')).toBe(1_500_000)
    expect(Number.isNaN(parseRupiah('20xyz'))).toBe(true)
  })
  it('numpad: appends digits and 000 without leading zeros, ⌫ deletes, caps the length', () => {
    expect(['5', '000'].reduce(numpadEdit, '')).toBe('5000')
    expect(['0', '0', '7'].reduce(numpadEdit, '')).toBe('7')
    expect(numpadEdit('5000', 'hapus')).toBe('500')
    expect(numpadEdit('', 'hapus')).toBe('')
    expect(numpadEdit('9'.repeat(13), '1')).toHaveLength(13)
  })
  it('cart qty: only a whole number 1–100.000 is applied ("1.5" is not 15)', () => {
    expect(qtyError('3')).toBeUndefined()
    expect(qtyError('1.5')).toBe('Harus bilangan bulat')
    expect(qtyError('')).toBe('Wajib diisi')
    expect(qtyError('0')).toBe('Minimal 1')
    expect(qtyError('100001')).toBe('Maksimal 100.000')
  })
  it('order discount: whole rupiah, not negative, not above the subtotal', () => {
    expect(discountError('', 4000)).toBeUndefined()
    expect(discountError('500', 4000)).toBeUndefined()
    expect(discountError('4.000', 4000)).toBeUndefined()
    expect(discountError('-500', 4000)).toBe('Diskon tidak boleh negatif')
    expect(discountError('1.5', 4000)).toBe('Harus bilangan bulat rupiah, misalnya 5.000')
    expect(discountError('4001', 4000)).toBe('Diskon melebihi subtotal')
  })
  it('the U7 case: 2 × Rp2.000, discount Rp500, voucher 10 %, tax 10 % → Rp3.465 (as pos-api)', () => {
    const subtotal = 4000
    const discount = 500
    const voucher = Math.floor(((subtotal - discount) * 10) / 100) // 350, computed by pos-api /vouchers/check
    const taxable = subtotal - discount - voucher
    expect(taxable + taxOf(taxable, 1000)).toBe(3465)
  })
  it('close shift difference: Pas / Kurang / Lebih with the absolute amount', () => {
    expect(cashDifference(133_000, 133_000)).toEqual({ label: 'Pas', amount: 0, sign: 0 })
    expect(cashDifference(130_000, 133_000)).toEqual({ label: 'Kurang', amount: 3_000, sign: -1 })
    expect(cashDifference(135_500, 133_000)).toEqual({ label: 'Lebih', amount: 2_500, sign: 1 })
  })
})

describe('cashRounding', () => {
  it('rounds up to the next Rp100 and leaves a boundary alone', () => {
    expect(cashRounding(200_123)).toBe(77)
    expect(cashRounding(200_100)).toBe(0)
    expect(cashRounding(1)).toBe(99)
    expect(cashRounding(99)).toBe(1)
    expect(cashRounding(0)).toBe(0)
  })
})

describe('hasRounding', () => {
  it('is true only for a positive rounding; missing or zero shows no line', () => {
    expect(hasRounding({ rounding: 50 })).toBe(true)
    expect(hasRounding({ rounding: 0 })).toBe(false)
    expect(hasRounding({})).toBe(false)
  })
})
