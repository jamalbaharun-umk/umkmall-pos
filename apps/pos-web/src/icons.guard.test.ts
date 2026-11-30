import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Guard for the owner's UI rule: icons come from `@umkmall/ui` (`Icon`), never straight from `lucide-react`.
 * pos-web has no ESLint, so this test plays `no-restricted-imports`. A file listed below still uses an icon the
 * library does not have yet; the list only shrinks, and a file leaves it once the library ships its icon.
 */
const SRC = join(__dirname)

const WAITING_FOR_LIBRARY_ICON: Record<string, string[]> = {
  'components/page.tsx': ['Inbox'],
  'nav.ts': ['menu icons with no library match'],
  'routes/kasir/masuk.tsx': ['Delete'],
  'routes/mulai/index.tsx': ['LayoutTemplate', 'Calculator'],
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return files(p)
    return /\.tsx?$/.test(n) ? [p] : []
  })
}

export const importsLucide = (src: string) => /from\s+['"]lucide-react['"]/.test(src)

describe('icons come from @umkmall/ui', () => {
  it('spots a lucide-react import', () => {
    expect(importsLucide(`import { X } from 'lucide-react'`)).toBe(true)
    expect(importsLucide(`import { Icon } from '@umkmall/ui/primitives'`)).toBe(false)
  })

  it('no file imports lucide-react except those waiting for a library icon', () => {
    const offenders = files(SRC)
      .filter((p) => !p.endsWith('.guard.test.ts'))
      .filter((p) => importsLucide(readFileSync(p, 'utf8')))
      .map((p) => relative(SRC, p).split('\\').join('/'))
    expect(offenders.filter((f) => !(f in WAITING_FOR_LIBRARY_ICON))).toEqual([])
    // A file that no longer needs lucide must leave the list, so the list cannot go stale.
    expect(Object.keys(WAITING_FOR_LIBRARY_ICON).filter((f) => !offenders.includes(f))).toEqual([])
  })
})
