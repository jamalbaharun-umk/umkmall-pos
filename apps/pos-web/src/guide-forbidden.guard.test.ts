import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * g67L-04: a screen's guide starts by itself on a first visit unless the page carries `data-forbidden`
 * (components/guide.tsx). A screen that answers "Hanya pemilik…" with its own empty state, instead of `Forbidden`,
 * must wrap it in `data-forbidden`, or the guide opens over the refusal and explains switches the actor lacks.
 */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return files(p)
    return /\.tsx$/.test(n) ? [p] : []
  })
}

describe('owner-only refusals hide the screen guide (g67L-04)', () => {
  it('every <Empty title="Hanya pemilik…"> sits inside data-forbidden', () => {
    const bad: string[] = []
    for (const f of files(join(__dirname, 'routes'))) {
      const lines = readFileSync(f, 'utf8').split('\n')
      lines.forEach((l, i) => {
        if (!/<Empty\s+title="Hanya pemilik/.test(l)) return
        const before = lines.slice(Math.max(0, i - 3), i).join('\n')
        if (!before.includes('data-forbidden')) bad.push(`${f.slice(__dirname.length + 1)}:${i + 1}`)
      })
    }
    expect(bad).toEqual([])
  })
})
