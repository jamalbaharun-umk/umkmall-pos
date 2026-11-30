import { describe, expect, it } from 'vitest'
import { appendUnit, formatMoneyInput, moneyTextError, moneyValue, readMoney } from './money-input'

describe('readMoney', () => {
  it.each([
    ['', 0],
    ['20.000', 20000],
    ['20000', 20000],
    ['Rp 500.000', 500000],
    ['20rb', 20000],
    ['20 ribu', 20000],
    ['1,5jt', 1500000],
    ['1,5 juta', 1500000],
    ['2jt', 2000000],
    ['0,5rb', 500],
    ['1.250.000', 1250000],
  ])('reads %j as %d', (text, value) => {
    expect(readMoney(text)).toEqual({ ok: true, value })
  })

  it.each(['1,5', '20.5', '1.5jt', '20,000', '0,0005rb', '-5000', '20rbu', 'abc', '1.2345', '5.000.00'])(
    'refuses %j',
    (text) => {
      expect(readMoney(text).ok).toBe(false)
      expect(moneyValue(text)).toBe(0)
      expect(moneyTextError(text)).toBeTruthy()
    },
  )

  it('refuses an amount beyond what the till can hold', () => {
    expect(readMoney('9999999jt').ok).toBe(false)
  })
})

describe('formatMoneyInput', () => {
  it('groups plain digits as they are typed', () => {
    expect(formatMoneyInput('45000')).toBe('45.000')
    expect(formatMoneyInput('007')).toBe('7')
    expect(formatMoneyInput('')).toBe('')
  })
  it('leaves shorthand and stray letters as typed', () => {
    expect(formatMoneyInput('20rb')).toBe('20rb')
    expect(formatMoneyInput('1,5jt')).toBe('1,5jt')
  })
})

describe('a pasted amount', () => {
  it('loses its Rp prefix', () => {
    expect(formatMoneyInput('Rp 1.250.000')).toBe('1.250.000')
  })
})

describe('appendUnit', () => {
  it('adds a unit to a plain number only', () => {
    expect(appendUnit('20', 'rb')).toBe('20rb')
    expect(appendUnit('1,5', 'jt')).toBe('1,5jt')
    expect(appendUnit('20rb', 'jt')).toBe('20rb')
    expect(appendUnit('', 'rb')).toBe('')
  })
})

describe('typing into a money field', () => {
  // Types the text one key at a time, the way a field calls onChange with the previous value.
  const typeKeys = (keys: string) => [...keys].reduce((shown, k) => formatMoneyInput(shown + k, shown), '')
  const backspace = (shown: string) => formatMoneyInput(shown.slice(0, -1), shown)

  it('groups what is typed digit by digit', () => {
    expect(typeKeys('200000')).toBe('200.000')
    expect(typeKeys('1250000')).toBe('1.250.000')
  })
  it('never turns "20.5" or "1.5" into another amount', () => {
    expect(typeKeys('1.5')).toBe('1.5')
    expect(readMoney(typeKeys('1.5')).ok).toBe(false)
    expect(readMoney(typeKeys('20.5')).ok).toBe(false)
    expect(readMoney(formatMoneyInput('20.5')).ok).toBe(false)
  })
  it('accepts a thousands dot typed by hand', () => {
    expect(readMoney(typeKeys('20.000'))).toEqual({ ok: true, value: 20000 })
  })
  it('does not stick when deleting from a grouped number', () => {
    let shown = typeKeys('20000')
    expect(shown).toBe('20.000')
    shown = backspace(shown)
    expect(shown).toBe('2.000')
    expect(readMoney(backspace(shown)).ok).toBe(true)
  })
})
