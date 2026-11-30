import { describe, expect, it } from 'vitest'
import type { Role } from './-api'
import { nextRoleIds } from './-role-pick'

const roles: Role[] = [
  { id: 'k', name: 'Kasir', permissions: ['sales.create'] },
  { id: 'p', name: 'Penagih', permissions: ['receivables.manage'] },
  { id: 'a', name: 'Admin', permissions: ['sales.create', 'reports.view'] },
]

describe('role pick for a new staff member', () => {
  it('replaces the default Kasir with a collector role', () => {
    expect(nextRoleIds(['k'], ['k', 'p'], ['k'], roles)).toEqual(['p'])
  })
  it('keeps both when the added role can sell', () => {
    expect(nextRoleIds(['k'], ['k', 'a'], ['k'], roles)).toEqual(['k', 'a'])
  })
  it('leaves later changes alone, so Kasir can be added back to a collector', () => {
    expect(nextRoleIds(['p'], ['p', 'k'], ['k'], roles)).toEqual(['p', 'k'])
    expect(nextRoleIds(['p'], [], ['k'], roles)).toEqual([])
  })
  it('does nothing without a default or when the default is unticked', () => {
    expect(nextRoleIds([], ['p'], [], roles)).toEqual(['p'])
    expect(nextRoleIds(['k'], [], ['k'], roles)).toEqual([])
  })
})
