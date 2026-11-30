import { describe, expect, it } from 'vitest'
import { storeHeaderLines } from './-store-header-lines'

describe('storeHeaderLines', () => {
  it('prints the name and address the profile has', () => {
    expect(storeHeaderLines({ name: ' Warung Bu Sari ', address: 'Jl. Mawar 2', hasLogo: false })).toEqual({
      name: 'Warung Bu Sari',
      address: 'Jl. Mawar 2',
      phone: '',
    })
    expect(storeHeaderLines({ name: 'W', address: 'A', phone: ' 0812-5550-1234 ', hasLogo: false }).phone).toBe('0812-5550-1234')
  })
  it('prints nothing for a store without a profile or a profile that could not be read', () => {
    expect(storeHeaderLines({ name: null, address: null, hasLogo: false })).toEqual({ name: '', address: '', phone: '' })
    expect(storeHeaderLines(null)).toEqual({ name: '', address: '', phone: '' })
  })
})
