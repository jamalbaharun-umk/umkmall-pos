import { describe, expect, it } from 'vitest'
import { homeAfterSignIn } from './-home'

describe('home after PIN sign-in', () => {
  it('sends sellers to the till, collectors to receivables, others home', () => {
    expect(homeAfterSignIn(['sales.create', 'receivables.manage'])).toBe('/kasir')
    expect(homeAfterSignIn(['receivables.manage'])).toBe('/piutang')
    expect(homeAfterSignIn([])).toBe('/')
  })
})
