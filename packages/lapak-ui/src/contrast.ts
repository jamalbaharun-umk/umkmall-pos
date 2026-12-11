import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Contrast arithmetic over the token files, for tests (Node only): a token's "R G B" resolved through its var()
 * chain, Lapak's tokens first and then the library's, and the WCAG contrast ratio of two colours.
 */
const lapak = readFileSync(join(__dirname, '../tokens.css'), 'utf8')
const upstream = readFileSync(join(__dirname, '../../ui/tokens.css'), 'utf8')

function defs(css: string) {
  const out = new Map<string, string>()
  for (const m of css.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) out.set(m[1], m[2].trim())
  return out
}
export const LAPAK = defs(lapak)
export const UPSTREAM = defs(upstream)

export function rgb(name: string, seen: string[] = []): number[] {
  if (seen.includes(name)) throw new Error(`var() loop at --${name}`)
  const raw = LAPAK.get(name) ?? UPSTREAM.get(name)
  if (raw === undefined) throw new Error(`--${name} is not defined`)
  const ref = raw.match(/^var\(--([a-z0-9-]+)\)$/)
  if (ref) return rgb(ref[1], [...seen, name])
  const ch = raw.match(/^(\d+)\s+(\d+)\s+(\d+)$/)
  if (!ch) throw new Error(`--${name} is not an "R G B" value`)
  return ch.slice(1, 4).map(Number)
}

function luminance([r, g, b]: number[]) {
  const f = (v: number) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

export function ratio(a: number[], b: number[]) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
