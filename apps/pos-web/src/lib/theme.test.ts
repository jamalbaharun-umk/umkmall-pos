import { describe, expect, it } from 'vitest'
import { THEME_BOOT, THEME_KEY, THEME_OPTIONS, isDark, readChoice } from './theme'

describe('Tampilan choice', () => {
  it('reads only a known stored value, else follows the device', () => {
    expect(readChoice('dark')).toBe('dark')
    expect(readChoice('light')).toBe('light')
    expect(readChoice(null)).toBe('system')
    expect(readChoice('blue')).toBe('system')
  })
  it('is dark when chosen, or when following a dark device', () => {
    expect(isDark('dark', false)).toBe(true)
    expect(isDark('light', true)).toBe(false)
    expect(isDark('system', true)).toBe(true)
    expect(isDark('system', false)).toBe(false)
  })
  it('offers Terang, Gelap and Ikuti perangkat, the last marked as the default', () => {
    expect(THEME_OPTIONS.map((o) => o.label)).toEqual(['Terang', 'Gelap', 'Ikuti perangkat'])
    expect(THEME_OPTIONS.find((o) => o.value === 'system')?.note).toBe('Awal')
  })
})

describe('the boot script before the first paint', () => {
  const run = (stored: string | null, deviceDark: boolean) => {
    const classes = new Set<string>()
    const env = {
      localStorage: { getItem: (k: string) => (k === THEME_KEY ? stored : null) },
      matchMedia: () => ({ matches: deviceDark }),
      document: { documentElement: { classList: { add: (c: string) => classes.add(c) } } },
    }
    new Function('localStorage', 'matchMedia', 'window', 'document', THEME_BOOT)(env.localStorage, env.matchMedia, env, env.document)
    return classes.has('dark')
  }
  it('agrees with isDark for every stored value and device setting', () => {
    for (const stored of ['light', 'dark', null, 'junk'])
      for (const deviceDark of [true, false]) expect(run(stored, deviceDark)).toBe(isDark(readChoice(stored), deviceDark))
  })
})
