import { describe, expect, it } from 'vitest'
import { homeAfterSignIn, isCollectorOnly } from './-home'

describe('home after PIN sign-in', () => {
  it('sends sellers to the till, collectors to receivables, others home', () => {
    expect(homeAfterSignIn(['sales.create', 'receivables.manage'])).toBe('/kasir')
    expect(homeAfterSignIn(['receivables.manage'])).toBe('/piutang')
    expect(homeAfterSignIn([])).toBe('/')
    expect(homeAfterSignIn(null)).toBe('/kasir')
  })
})

describe('collector-only', () => {
  const can = (list: string[]) => (p: string) => list.includes(p)
  it('is a collector who neither sells nor reads reports', () => {
    expect(isCollectorOnly(can(['receivables.manage']))).toBe(true)
    expect(isCollectorOnly(can(['receivables.manage', 'sales.create']))).toBe(false)
    expect(isCollectorOnly(can(['receivables.manage', 'reports.view']))).toBe(false)
    expect(isCollectorOnly(can([]))).toBe(false)
  })
})
