import { describe, expect, it } from 'vitest'
import { clerkPublishableKey, clerkSessionIdOf, clerkTokenOf } from './clerk'

const token = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`

describe('Clerk helpers (plan 2026-12-11-009)', () => {
  it('turns Clerk on only with a publishable key of the right shape', () => {
    expect(clerkPublishableKey({ CLERK_PUBLISHABLE_KEY: 'pk_test_Y2xlcmsuZXhhbXBsZS5jb20k' })).toBe('pk_test_Y2xlcmsuZXhhbXBsZS5jb20k')
    expect(clerkPublishableKey({ CLERK_PUBLISHABLE_KEY: ' pk_live_Y2xlcmsuZXhhbXBsZS5jb20k ' })).toBe('pk_live_Y2xlcmsuZXhhbXBsZS5jb20k')
    for (const bad of [undefined, '', ['sk', 'test', 'Y2xlcmsuZXhhbXBsZS5jb20k'].join('_'), 'pk_test_<script>', 'pk_test_'])
      expect(clerkPublishableKey({ CLERK_PUBLISHABLE_KEY: bad })).toBeUndefined()
  })

  it('accepts only a JWT-shaped session token', () => {
    expect(clerkTokenOf('a.b.c')).toBe('a.b.c')
    for (const bad of [undefined, '', 'a.b', 'a.b.c.d', 'a b.c.d', 'x'.repeat(9000)]) expect(clerkTokenOf(bad)).toBeUndefined()
  })

  it('reads the Clerk session id to park, or nothing from anything else', () => {
    expect(clerkSessionIdOf(token({ sid: 'sess_2abc' }))).toBe('sess_2abc')
    for (const bad of [undefined, 'nope', token({}), token({ sid: 'sess-with-dash' }), token({ sid: 1 })])
      expect(clerkSessionIdOf(bad)).toBeUndefined()
  })
})
