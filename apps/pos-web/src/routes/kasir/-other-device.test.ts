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
