import { describe, expect, it } from 'vitest'
import { debtWarning, downPaymentForMax, downPaymentProblem, dueDaysError, dueText, newKasbon } from './-kasbon'

const rp = (n: number) => `Rp${n.toLocaleString('id-ID')}`
const credit = (owed: number, overdueDays = 0) => ({ owed, overdueDays, creditLimit: null, defaultDueDays: 14 })

describe('kasbon tab (design 60)', () => {
  it('warns about an earlier debt, with how late it is', () => {
    expect(debtWarning(credit(75_000, 5), rp)).toBe('Masih berutang Rp75.000, terlambat 5 hari.')
    expect(debtWarning(credit(75_000), rp)).toBe('Masih berutang Rp75.000.')
    expect(debtWarning(credit(0), rp)).toBeNull()
    expect(debtWarning(null, rp)).toBeNull()
  })

  it('a down payment never pays the whole bill: equal goes to Tunai, more is refused', () => {
    expect(downPaymentProblem(45_000, 0)).toBeNull()
    expect(downPaymentProblem(45_000, 10_000)).toBeNull()
    expect(downPaymentProblem(45_000, 45_000)).toBe('pay_cash')
    expect(downPaymentProblem(45_000, 50_000)).toBe('invalid')
    expect(downPaymentProblem(45_000, Number.NaN)).toBe('invalid')
    expect(newKasbon(45_000, 10_000)).toBe(35_000)
    expect(newKasbon(45_000, Number.NaN)).toBe(45_000)
  })

  it('due days are 1 to 365 whole days', () => {
    expect(dueText(14)).toBe('Jatuh tempo 14 hari.')
    expect(dueDaysError('30')).toBeUndefined()
    for (const bad of ['0', '366', '1,5', '', 'dua']) expect(dueDaysError(bad)).toBeDefined()
  })

  it('"Ubah jumlah kasbon" sets the down payment that leaves only what is allowed', () => {
    expect(downPaymentForMax(45_000, 20_000)).toBe(25_000)
    expect(downPaymentForMax(45_000, 50_000)).toBe(0)
  })
})
