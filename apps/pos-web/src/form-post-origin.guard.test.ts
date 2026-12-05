import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Guard (security audit 2026-12-04): a server route that takes a form POST (`/keluar`, `/masuk/*`) changes the
 * session, and TanStack's CSRF check covers server functions only. Every such handler refuses another site's form
 * with `sameOriginRequest()` (lib/session.server.ts), as `/masuk/ulang` did first.
 */
const ROUTES = join(__dirname, 'routes')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : []
  })
}

describe('form POST routes', () => {
  it('every server POST handler checks the request comes from the POS itself', () => {
    const posts = files(ROUTES).filter((p) => /\bPOST:\s*async/.test(readFileSync(p, 'utf8')))
    expect(posts.length).toBeGreaterThan(0)
    const missing = posts.filter((p) => !readFileSync(p, 'utf8').includes('sameOriginRequest()')).map((p) => relative(ROUTES, p))
    expect(missing).toEqual([])
  })
})
