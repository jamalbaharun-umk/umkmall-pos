import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Security audit 2026-12-04: the offline /kasir copy (public/sw.js) holds whoever was signed in. A sign-in or session
 * swap done by a server function makes no POST /masuk/* the worker could see, so the page that calls one must drop the
 * copy itself: `forgetTillCopy()` or `switchSessionAndReload()` (which calls it).
 */
const SRC = __dirname
const SWAPS = /\b(pinSignIn|verifyOtp|startHelper|endHelper|closeHelper)\(/

const code = (p: string) => readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return files(p)
    return /\.tsx$/.test(n) && !n.includes('.test.') ? [p] : []
  })
}

describe('sign-in drops the offline till copy', () => {
  it('every page that signs in or swaps the session by a server function forgets the /kasir copy', () => {
    const callers = files(join(SRC, 'routes')).filter((p) => SWAPS.test(code(p)))
    expect(callers.length).toBeGreaterThanOrEqual(3)
    const missing = callers
      .filter((p) => !/\b(forgetTillCopy|switchSessionAndReload)\(/.test(code(p)))
      .map((p) => relative(SRC, p))
    expect(missing).toEqual([])
  })
})
