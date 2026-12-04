import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Security audit 2026-12-04: a report download (kasbon names and amounts, sales, profit) is store data. Every server
 * route that answers a file `attachment` says `cache-control: no-store`, so no shared or browser cache keeps it.
 */
const ROUTES = join(__dirname, 'routes')

function serverRoutes(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return serverRoutes(p)
    return /\.ts$/.test(n) && !n.startsWith('-') && !n.includes('.test.') ? [p] : []
  })
}

describe('downloads are not cached', () => {
  it('every route that answers an attachment sets cache-control no-store', () => {
    const downloads = serverRoutes(ROUTES).filter((p) => /content-disposition['"]?\s*:\s*[`'"]attachment/.test(readFileSync(p, 'utf8')))
    expect(downloads.length).toBeGreaterThanOrEqual(3)
    const missing = downloads.filter((p) => !/'cache-control':\s*'no-store'/.test(readFileSync(p, 'utf8'))).map((p) => relative(ROUTES, p))
    expect(missing).toEqual([])
  })
})
