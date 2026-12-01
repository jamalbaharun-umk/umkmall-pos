import { describe, expect, it } from 'vitest'
import { looksOffline } from './offline-error'

describe('looksOffline (r8-02)', () => {
  it('is offline whenever the browser says so', () => {
    expect(looksOffline(new Error('boom'), false)).toBe(true)
  })
  it('knows the browsers’ own network messages', () => {
    for (const m of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.', 'fetch failed'])
      expect(looksOffline(new Error(m), true)).toBe(true)
  })
  it('leaves a real server error alone', () => {
    expect(looksOffline(new Error('Anda tidak punya izin untuk ini'), true)).toBe(false)
    expect(looksOffline(undefined, true)).toBe(false)
  })
})
