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

import { offlineExtra } from './offline-error'

describe('offlineExtra (R9-a4-06)', () => {
  it('names what to do for closing the till and the drawer, nothing elsewhere', () => {
    expect(offlineExtra('/kasir/tutup')).toMatch(/Tutup kasir nanti/)
    expect(offlineExtra('/kasir/kas-laci')).toMatch(/laci/)
    expect(offlineExtra('/laporan')).toBeNull()
  })
})
