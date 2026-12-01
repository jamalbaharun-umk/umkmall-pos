import { describe, expect, it } from 'vitest'
import { otherDeviceNote } from './-other-device'

describe('otherDeviceNote', () => {
  it('is empty with no other device', () => {
    expect(otherDeviceNote(null)).toBe('')
    expect(otherDeviceNote(undefined)).toBe('')
  })
  it('names the other device', () => {
    expect(otherDeviceNote('Kasir belakang')).toContain('"Kasir belakang"')
  })
})

import { dismissOtherDevice, keepOtherDevice, keptOtherDevice, otherDeviceBanner } from './-other-device'

describe('other device banner (a4-09)', () => {
  const m = new Map<string, string>()
  const store = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  }
  it('keeps the name until it is dismissed, and ignores no name', () => {
    keepOtherDevice(store, undefined)
    expect(keptOtherDevice(store)).toBeNull()
    keepOtherDevice(store, 'HP Kasir 2')
    expect(keptOtherDevice(store)).toBe('HP Kasir 2')
    expect(otherDeviceBanner('HP Kasir 2')).toMatch(/"HP Kasir 2"/)
    dismissOtherDevice(store)
    expect(keptOtherDevice(store)).toBeNull()
    expect(keptOtherDevice(null)).toBeNull()
  })
})
