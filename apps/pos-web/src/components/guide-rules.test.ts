import { describe, expect, it } from 'vitest'
import {
  AUTO_STARTED_KEY,
  autoStartedThisSession,
  blocksGuide,
  DEVICE_GUIDES_KEY,
  markAutoStarted,
  readDeviceProgress,
  shownStep,
  writeDeviceProgress,
} from './guide-rules'

describe('guide rules (UMK-2134)', () => {
  const doc = (match: string | null) => ({ querySelector: (s: string) => (match && s.includes(match) ? {} : null) }) as never

  it('hides the guide while a dialog, a payment sheet or a PIN entry is open', () => {
    expect(blocksGuide(doc('[role="dialog"]'))).toBe(true)
    expect(blocksGuide(doc('[role="alertdialog"]'))).toBe(true)
    expect(blocksGuide(doc('[autocomplete="one-time-code"]'))).toBe(true)
    expect(blocksGuide(doc(null))).toBe(false)
  })

  it('keeps a helper guide mark on the device, and ignores storage it cannot use (UMK-2124)', () => {
    const data: Record<string, string> = {}
    const storage = { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) }
    expect(readDeviceProgress(storage).size).toBe(0)
    expect(writeDeviceProgress(storage, 'kasir.pembantu', 'skipped')).toBe(true)
    expect(writeDeviceProgress(storage, 'other', 'done')).toBe(true)
    expect([...readDeviceProgress(storage)]).toEqual([
      ['kasir.pembantu', 'skipped'],
      ['other', 'done'],
    ])
    data[DEVICE_GUIDES_KEY] = '{"a":"done","b":"maybe"}'
    expect([...readDeviceProgress(storage)]).toEqual([['a', 'done']])
    data[DEVICE_GUIDES_KEY] = 'not json'
    expect(readDeviceProgress(storage).size).toBe(0)
    expect(readDeviceProgress(undefined).size).toBe(0)
    expect(writeDeviceProgress(undefined, 'x', 'done')).toBe(false)
    const throwing = { getItem: () => null, setItem: () => { throw new Error('full') } }
    expect(writeDeviceProgress(throwing, 'x', 'done')).toBe(false)
  })
})

describe('guide rules (UMK-2154, design 55)', () => {
  const targets = ['search', 'scan', 'cart', 'guide-button']
  const on = (...present: string[]) => (t: string) => present.includes(t)

  it('skips steps whose element is not on the page, forward and back', () => {
    expect(shownStep(targets, 0, 1, on('search', 'cart', 'guide-button'))).toBe(0)
    expect(shownStep(targets, 1, 1, on('search', 'cart', 'guide-button'))).toBe(2)
    expect(shownStep(targets, 1, -1, on('search', 'cart'))).toBe(0)
  })

  it('answers -1 when no step is left, so the guide ends instead of showing an empty card', () => {
    expect(shownStep(targets, 3, 1, on('search'))).toBe(-1)
    expect(shownStep(targets, 0, 1, on())).toBe(-1)
    expect(shownStep(targets, 0, -1, on('cart'))).toBe(-1)
  })

  it('starts at most one guide by itself per browser session', () => {
    const store = new Map<string, string>()
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
    expect(autoStartedThisSession(storage)).toBe(false)
    markAutoStarted(storage)
    expect(autoStartedThisSession(storage)).toBe(true)
    expect(store.get(AUTO_STARTED_KEY)).toBe('1')
  })

  it('reads a browser without storage as "not started" and never throws', () => {
    const throwing = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } }
    expect(autoStartedThisSession(undefined)).toBe(false)
    expect(autoStartedThisSession(throwing)).toBe(false)
    expect(() => markAutoStarted(throwing)).not.toThrow()
  })
})
