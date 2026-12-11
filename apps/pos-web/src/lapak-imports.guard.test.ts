import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Design 80 (owner 2026-12-11): screens build from `@lapak/ui`, the POS design system that wraps @umkmall/ui. A
 * direct `@umkmall/ui` import would skip the Lapak layer, so this test plays `no-restricted-imports` (pos-web has no
 * ESLint). The stylesheet still loads the library's tokens and theme before Lapak's: that is app.css, not a screen.
 */
const SRC = join(__dirname)

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return files(p)
    return /\.tsx?$/.test(n) ? [p] : []
  })
}

export const importsLibrary = (src: string) => /(?:from\s+|import\s*\(\s*|import\s+)['"]@umkmall\/ui(?:\/[^'"]*)?['"]/.test(src)

describe('screens import @lapak/ui, never @umkmall/ui', () => {
  it('spots a direct library import', () => {
    expect(importsLibrary(`import { Button } from '@umkmall/ui/primitives'`)).toBe(true)
    expect(importsLibrary(`import { Button } from '@umkmall/ui'`)).toBe(true)
    expect(importsLibrary(`const m = await import('@umkmall/ui')`)).toBe(true)
    expect(importsLibrary(`import { Button } from '@lapak/ui/primitives'`)).toBe(false)
  })

  it('no source file imports @umkmall/ui', () => {
    const offenders = files(SRC)
      .filter((p) => !p.endsWith('lapak-imports.guard.test.ts'))
      .filter((p) => importsLibrary(readFileSync(p, 'utf8')))
      .map((p) => relative(SRC, p).split('\\').join('/'))
    expect(offenders).toEqual([])
  })

  it('app.css loads the Lapak tokens after the library tokens, and scans the Lapak sources', () => {
    const css = readFileSync(join(SRC, 'styles/app.css'), 'utf8')
    const lib = css.indexOf('@import "@umkmall/ui/tokens.css"')
    const lapak = css.indexOf('@import "@lapak/ui/tokens.css"')
    expect(lib).toBeGreaterThan(-1)
    expect(lapak).toBeGreaterThan(lib)
    expect(css).toContain('@source "../../../../packages/lapak-ui/src"')
    expect(css).toContain('@source "../../../../node_modules/@lapak/ui/src"')
  })
})
