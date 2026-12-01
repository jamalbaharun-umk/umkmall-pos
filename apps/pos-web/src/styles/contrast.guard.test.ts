import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Guard for the antislop audit (1 Dec 2026): the text inks app.css sets over the library's tokens pass WCAG AA
 * (4.5:1) on every background they are read on. The library's own values (#93a2b0 secondary, #0ea06e success,
 * #f59e0b warning) fail it, so dropping the override turns this test red.
 */
const css = readFileSync(join(__dirname, 'app.css'), 'utf8')

const WHITE = [255, 255, 255]
const PAGE = [246, 246, 246]
const SUCCESS_BADGE = [236, 253, 247]
const WARNING_BADGE = [255, 248, 230]
const BRAND_TINT = [240, 247, 255]

const INKS: Record<string, number[][]> = {
  '--text-default-secondary': [WHITE, PAGE],
  '--text-default-success': [WHITE, PAGE, SUCCESS_BADGE],
  '--text-default-warning': [WHITE, PAGE, WARNING_BADGE],
  '--text-default-brand': [WHITE, PAGE, BRAND_TINT],
  // a fill under white text (the success toast): the same test with the colours swapped
  '--surface-default-success': [WHITE],
}

function ink(name: string): number[] {
  const all = [...css.matchAll(new RegExp(`${name}:\\s*(\\d+)\\s+(\\d+)\\s+(\\d+)`, 'g'))]
  expect(all.length, `${name} is set in app.css`).toBeGreaterThan(0)
  return all[all.length - 1].slice(1, 4).map(Number)
}

function luminance([r, g, b]: number[]) {
  const f = (v: number) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

function ratio(a: number[], b: number[]) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('text inks meet AA contrast', () => {
  for (const [name, backgrounds] of Object.entries(INKS)) {
    it(name, () => {
      const color = ink(name)
      for (const bg of backgrounds) expect(ratio(color, bg), `${name} on rgb(${bg})`).toBeGreaterThanOrEqual(4.5)
    })
  }
})
