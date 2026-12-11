import { describe, expect, it } from 'vitest'
import { LAPAK, LAPAK_DARK, UPSTREAM, ratio, rgb, type Theme } from './contrast'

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
  ['lapak-on-brand', ['surface-default-brand', 'surface-hover-brand', 'surface-active-brand']],
  ['lapak-on-pill', ['lapak-pill']],
  ['text-default-invert', ['surface-default-brand', 'surface-default-success', 'surface-default-warning', 'surface-default-error']],
  ['lapak-on-accent', ['lapak-accent']],
  // the soft yellow carries the amber word, which is dark ink in light and light amber in dark
  ['text-default-warning', ['lapak-accent-soft']],
]

describe.each<Theme>(['light', 'dark'])('every text pair is at least 4.5:1 (%s)', (theme) => {
  for (const [ink, backgrounds] of TEXT) {
    for (const bg of backgrounds) {
      it(`${ink} on ${bg}`, () => expect(ratio(rgb(ink, theme), rgb(bg, theme))).toBeGreaterThanOrEqual(4.5))
    }
  }
})

describe('the dark theme is its own values (design 80 picture 2)', () => {
  it.each([
    ['brand-b400', '#B79CFF'],
    ['brand-b600', '#D6C7FF'],
    ['brand-b10', '#2B1F5C'],
    ['lapak-accent', '#FFD23F'],
    ['lapak-on-brand', '#190A44'],
    ['neutral-n400', '#F1EDFF'],
    ['neutral-n200', '#B9B3D4'],
    ['neutral-n30', '#2E2650'],
    ['neutral-n20', '#120E22'],
    ['neutral-n0', '#1B1530'],
    ['green-g500', '#6FD17B'],
    ['yellow-y500', '#FFCB57'],
    ['red-r450', '#FF8A80'],
  ])('%s is %s', (token, value) => expect(rgb(token, 'dark')).toEqual(hex(value)))
  it('changes only steps and roles the light theme has', () => {
    for (const name of LAPAK_DARK.keys()) if (name !== 'lapak-shadow-tap') expect(LAPAK.has(name) || UPSTREAM.has(name), name).toBe(true)
  })
})

describe('graphics are at least 3:1 on white', () => {
  it.each(['brand-b400', 'brand-b600', 'brand-b300', 'neutral-n100', 'icon-default-success', 'icon-default-warning', 'icon-default-error'])(
    '%s',
    (token) => expect(ratio(rgb(token), rgb('neutral-n0'))).toBeGreaterThanOrEqual(3),
  )
  it.each(['brand-b400', 'brand-b600', 'neutral-n100', 'icon-default-success', 'icon-default-warning', 'icon-default-error'])(
    '%s on the dark card',
    (token) => expect(ratio(rgb(token, 'dark'), rgb('neutral-n0', 'dark'))).toBeGreaterThanOrEqual(3),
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
