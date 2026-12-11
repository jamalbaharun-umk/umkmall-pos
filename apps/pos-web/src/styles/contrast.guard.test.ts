import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ratio, rgb } from '../../../../packages/lapak-ui/src/contrast'

/**
 * Guard for the antislop audit (1 Dec 2026) and design 80: the light theme's colours come from the Lapak tokens
 * (packages/lapak-ui/tokens.css, whose own test holds every text pair to 4.5:1), and app.css only points at them.
 * A hard-coded colour in its light roles would skip both checks, so this test fails one.
 */
const css = readFileSync(join(__dirname, 'app.css'), 'utf8')

describe('app.css light roles read the Lapak tokens', () => {
  it('the first :root block sets no colour of its own', () => {
    const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')))
    const roles = [...root.matchAll(/^\s*--(background|foreground|card|popover|primary|secondary|muted|accent|destructive|border|input|ring|chart-\d|sidebar)[a-z-]*:\s*([^;]+);/gm)]
    expect(roles.length).toBeGreaterThan(30)
    for (const [, name, value] of roles) expect(value, `--${name}`).toMatch(/^rgb\(var\(--[a-z0-9-]+\)\)$/)
  })
})

describe('chart status badges (dashboard "Menipis", "Habis") meet AA contrast', () => {
  const theme = readFileSync(join(__dirname, '../../../../packages/ui/src/primitives/Charts/theme.tsx'), 'utf8')
  for (const status of ['warn', 'bad']) {
    it(`--ds-chart-status-${status} in the light theme`, () => {
      // The first definition is the light theme's; the dark one follows it.
      const m = theme.match(new RegExp(`--ds-chart-status-${status}:\\s*var\\(--([a-z0-9-]+)\\)`))
      expect(m).not.toBeNull()
      expect(ratio(rgb(m![1]), [255, 255, 255])).toBeGreaterThanOrEqual(4.5)
    })
  }
  it('badge text is 12 px', () => {
    expect(theme).toMatch(/\.ds-chart-badge\{[^}]*font-size:0\.75rem/)
  })
})
