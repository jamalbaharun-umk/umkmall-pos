import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ILLUSTRATION_KINDS } from './illustration'

/**
 * Design 79 guards: the state illustrations draw with the theme's tokens only, move with transform and opacity only,
 * stop under reduced motion and while the page is hidden, and every empty state names its illustration.
 */
const SRC = join(__dirname, '..')
const tsx = readFileSync(join(__dirname, 'illustration.tsx'), 'utf8')
const css = readFileSync(join(SRC, 'styles', 'illustration.css'), 'utf8')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return files(p)
    return /\.tsx$/.test(n) ? [p] : []
  })
}

/** The opening tags of `<Empty` (not `<EmptyList`) that do not set `kind`. */
export function emptyWithoutKind(src: string): string[] {
  return [...src.matchAll(/<Empty\b(?!List)([^>]*?)(?:\/>|>)/gs)].map((m) => m[0]).filter((tag) => !/\bkind=/.test(tag))
}

describe('state illustrations (design 79)', () => {
  it('has the fourteen drawings of the design', () => {
    expect(ILLUSTRATION_KINDS).toHaveLength(14)
    for (const kind of ILLUSTRATION_KINDS) expect(tsx).toMatch(new RegExp(`^\\s+${kind}:`, 'm'))
  })

  it('draws with theme tokens only: no fixed colour in the drawing or its css', () => {
    expect(tsx).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    expect(tsx).not.toMatch(/\b(?:rgb|hsl|oklch)\(/i)
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    // every colour in the css reads a token
    for (const m of css.matchAll(/\b(rgb|hsl|oklch)\(([^)]*)\)/gi)) expect(m[2]).toMatch(/^var\(--/)
  })

  it('moves with transform, opacity and the tick stroke only (no layout work)', () => {
    const frames = [...css.matchAll(/@keyframes\s+[\w-]+\s*\{([\s\S]*?)\}\s*\}/g)].map((m) => m[1])
    expect(frames.length).toBeGreaterThan(5)
    for (const body of frames)
      for (const prop of body.matchAll(/([a-z-]+)\s*:/g)) expect(['transform', 'opacity', 'stroke-dashoffset']).toContain(prop[1])
  })

  it('stops under reduced motion and pauses while the page is hidden', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.il \*, \.il-appear \{ animation: none !important; \}/)
    expect(css).toMatch(/html\[data-motion-paused\] \.il \*/)
    expect(css).toMatch(/html\[data-motion-paused\] \[data-skeleton\] \*/)
    expect(tsx).toContain("setAttribute('data-motion-paused'")
  })

  it('is decorative: hidden from screen readers', () => {
    expect(tsx).toMatch(/aria-hidden="true"/)
    expect(tsx).toMatch(/focusable="false"/)
  })

  it('spots an empty state without its illustration', () => {
    expect(emptyWithoutKind('<Empty title="x" />')).toHaveLength(1)
    expect(emptyWithoutKind('<Empty kind="box" title="x" />')).toEqual([])
    expect(emptyWithoutKind('<Empty\n  kind={q ? "search" : "box"}\n  title="x">')).toEqual([])
    expect(emptyWithoutKind('<EmptyList filter={f} />')).toEqual([])
  })

  it('every empty state names its illustration', () => {
    const offenders = files(SRC).flatMap((p) => emptyWithoutKind(readFileSync(p, 'utf8')).map((t) => `${relative(SRC, p)}: ${t.slice(0, 60)}`))
    expect(offenders).toEqual([])
  })
})
