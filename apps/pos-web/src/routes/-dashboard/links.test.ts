import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { REPORTS } from '../laporan/-reports'

// UMK-2148: the "Buka laporan …" buttons linked to `/laporan/sales` and `/laporan/products`, which are no report.
describe('dashboard report links', () => {
  it('only name reports that exist', () => {
    const src = readFileSync(new URL('./cards.tsx', import.meta.url), 'utf8')
    const slugs = [...src.matchAll(/params=\{\{ jenis: '([^']+)' \}\}/g)].map((m) => m[1])
    expect(slugs.length).toBeGreaterThan(0)
    for (const slug of slugs) expect(Object.keys(REPORTS)).toContain(slug)
  })
})
