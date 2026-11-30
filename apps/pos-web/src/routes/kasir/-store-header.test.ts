import { describe, expect, it } from 'vitest'
import { storeHeaderLines } from './-store-header-lines'

describe('storeHeaderLines', () => {
  it('prints the name and address the profile has', () => {
    expect(storeHeaderLines({ name: ' Warung Bu Sari ', address: 'Jl. Mawar 2', hasLogo: false })).toEqual({
      name: 'Warung Bu Sari',
      address: 'Jl. Mawar 2',
    })
  })
  it('prints nothing for a store without a profile or a profile that could not be read', () => {
    expect(storeHeaderLines({ name: null, address: null, hasLogo: false })).toEqual({ name: '', address: '' })
    expect(storeHeaderLines(null)).toEqual({ name: '', address: '' })
  })
})
