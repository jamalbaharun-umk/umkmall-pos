import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Guard for the antislop audit (1 Dec 2026): every Button, Chip and SegmentedControl segment is at least 44 px tall,
 * the library's small steps (36 to 42 px) included, and an icon-only Button is 44 x 44. app.css sets it over the
 * library's classes, so dropping the rule turns this test red.
 */
const css = readFileSync(join(__dirname, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

function blockOf(selectorPart: string): string {
  const at = css.indexOf(selectorPart)
  expect(at, `app.css has a rule for ${selectorPart}`).toBeGreaterThan(-1)
  return css.slice(at, css.indexOf('}', at))
}

describe('tap targets in app.css', () => {
  it('gives the Button, the Chip and the segments a 44 px minimum height', () => {
    for (const part of ['[class*="rounded-full"][class*="duration-150"]:not(', 'button[class*="inline-flex"][class*="rounded-ds-full"]', '[role="radiogroup"] > button[role="radio"] {']) {
      expect(blockOf(part)).toMatch(/min-height:\s*44px/)
    }
  })
  it('gives an icon-only Button a 44 px minimum width', () => {
    expect(blockOf(':is([class~="p-2.5"]')).toMatch(/min-width:\s*44px/)
  })
  it('keeps the two packages/ui changes the owner allowed: the sidebar toggle and the small field box (POS-COPY.md)', () => {
    const ui = (f: string) => readFileSync(join(__dirname, '../../../../packages/ui/src/primitives', f), 'utf8')
    expect(ui('sidebar-classes.ts')).toMatch(/SIDEBAR_TOGGLE = `flex h-11 w-11 /)
    expect(ui('field-classes.ts')).toMatch(/small: 'min-h-11 gap-ds-3xs px-ds-md py-ds-xs/)
  })
  it('gives the pager its 44 x 44 squares', () => {
    const block = blockOf('nav[aria-label="Navigasi halaman"]')
    expect(block).toMatch(/min-width:\s*44px/)
    expect(block).toMatch(/min-height:\s*44px/)
  })
})
