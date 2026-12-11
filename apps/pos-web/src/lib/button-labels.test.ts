import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { actionRowClass } from './action-row'

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.tsx') ? [p] : []
  })
}

describe('button labels', () => {
  it('a back-button label is at most three words', () => {
    const long: string[] = []
    for (const f of files(join(__dirname, '..', 'routes')))
      for (const m of readFileSync(f, 'utf8').matchAll(/>(Kembali[^<>{}\n]*)</g))
        if (m[1].trim().split(/\s+/).length > 3) long.push(`${f}: ${m[1]}`)
    expect(long).toEqual([])
  })

  it('an Empty-state action is wrapped in the action row (44 px high buttons)', () => {
    // Design 79: Empty draws through StateView, which holds the action row.
    const src = readFileSync(join(__dirname, '..', 'components', 'illustration.tsx'), 'utf8')
    expect(src).toMatch(/\{action && <div className=\{actionRowClass\(/)
    expect(actionRowClass()).toContain('[&>*]:h-11!')
  })

  it('a phone picks a report from one dropdown; the tab row shows from sm and wraps, labels on one line (R8-01, R10 a8-06)', () => {
    const src = readFileSync(join(__dirname, '..', 'routes', 'laporan', '-ui.tsx'), 'utf8')
    expect(src).toMatch(/<div className="sm:hidden[^"]*">\s*<Select/)
    expect(src).toContain('flex flex-wrap gap-1 rounded-xl bg-default-primary p-1 max-sm:hidden')
    expect(src).not.toContain('SCROLL_ROW')
    // R10 g69-14: every tab is a 44 px target.
    const tabs = src.match(/className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3 py-2/g) ?? []
    expect(tabs.length).toBe(8)
    expect(src.match(/<Link /g)?.length).toBe(8)
  })
})
