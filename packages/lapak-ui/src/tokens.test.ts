import { describe, expect, it } from 'vitest'
import { LAPAK, UPSTREAM, ratio, rgb } from './contrast'

/**
 * Design 80's contrast rules, read from the token file itself: every role resolved through its var() chain, then
 * each text pair held to WCAG AA (4.5:1), each graphic (chart bars, status icons) to 3:1. Change a palette step and a
 * pair that drops below fails here, by name.
 */
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))

describe('Lapak palette is the approved one (design 80 v5)', () => {
  it.each([
    ['brand-b400', '#6C3BE2'],
    ['brand-b600', '#3B1D9B'],
    ['brand-b300', '#8B67EC'],
    ['brand-b10', '#EEE8FD'],
    ['lapak-accent', '#FFC400'],
    ['neutral-n400', '#1A1530'],
    ['neutral-n300', '#52506A'],
    ['neutral-n30', '#E2DDF3'],
    ['neutral-n20', '#F7F5FC'],
    ['green-g500', '#1B6B2A'],
    ['yellow-y500', '#9A5800'],
    ['red-r450', '#C42418'],
  ])('%s is %s', (token, value) => expect(rgb(token)).toEqual(hex(value)))
})

const PANELS = ['surface-default-primary', 'surface-default-secondary', 'lapak-page']

const TEXT: [string, string[]][] = [
  ['text-default-primary', [...PANELS, 'surface-weak-brand']],
  ['text-default-secondary', [...PANELS, 'neutral-n30']],
  ['text-default-muted', PANELS],
  ['text-default-brand', [...PANELS, 'surface-weak-brand']],
  ['text-active-brand', ['surface-weak-brand']],
  ['text-default-success', [...PANELS, 'surface-weak-success']],
  ['text-default-warning', [...PANELS, 'surface-weak-warning']],
  ['text-default-error', [...PANELS, 'surface-weak-error']],
  ['callout-default-text', ['callout-default-surface']],
  // fills under white text: buttons, the hero, its pill, solid toasts
  ['lapak-on-brand', ['surface-default-brand', 'surface-hover-brand', 'surface-active-brand', 'lapak-pill']],
  ['text-default-invert', ['surface-default-brand', 'surface-default-success', 'surface-default-warning', 'surface-default-error']],
  ['lapak-on-accent', ['lapak-accent', 'lapak-accent-soft']],
]

describe('every text pair is at least 4.5:1', () => {
  for (const [ink, backgrounds] of TEXT) {
    for (const bg of backgrounds) {
      it(`${ink} on ${bg}`, () => expect(ratio(rgb(ink), rgb(bg))).toBeGreaterThanOrEqual(4.5))
    }
  }
})

describe('graphics are at least 3:1 on white', () => {
  it.each(['brand-b400', 'brand-b600', 'brand-b300', 'neutral-n100', 'icon-default-success', 'icon-default-warning', 'icon-default-error'])(
    '%s',
    (token) => expect(ratio(rgb(token), rgb('neutral-n0'))).toBeGreaterThanOrEqual(3),
  )
})

describe('the bright purple never carries text', () => {
  it('no text or text-like role points at brand-b300', () => {
    const textRoles = [...LAPAK.entries()].filter(([n]) => /^(text|lapak-on)-/.test(n))
    expect(textRoles.filter(([, v]) => v === 'var(--brand-b300)').map(([n]) => n)).toEqual([])
  })
})

describe('the library has no role Lapak forgot', () => {
  it('every colour role of @umkmall/ui is given a Lapak value', () => {
    const roles = [...UPSTREAM.entries()]
      .filter(([n, v]) => /^(text|icon|surface|border|callout)-/.test(n) && /^\d+ \d+ \d+$/.test(v))
      .map(([n]) => n)
    const kept = ['text-chip-price', 'text-tile-yellow', 'text-tile-orange', 'text-coin-default', 'icon-tile-yellow',
      'icon-tile-orange', 'icon-coin-default', 'surface-tile-orange']
    expect(roles.filter((n) => !LAPAK.has(n) && !kept.includes(n))).toEqual([])
  })
})
