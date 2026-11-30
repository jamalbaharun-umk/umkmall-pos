import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PERMISSION_HELP, PERMISSION_LABELS } from './-permission-help'

describe('permission help', () => {
  it('every permission pos-api knows has a label and a plain help line (a new one must add both)', () => {
    const src = readFileSync(new URL('../../../../pos-api/src/staff/permissions.ts', import.meta.url), 'utf8')
    const block = /export const PERMISSIONS = \[([\s\S]*?)\] as const/.exec(src)?.[1] ?? ''
    const keys = [...block.matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map((m) => m[1])
    expect(keys.length).toBeGreaterThan(10)
    for (const k of keys) {
      expect(PERMISSION_LABELS[k], `${k} label`).toBeTruthy()
      expect(PERMISSION_HELP[k]?.help, `${k} help`).toBeTruthy()
    }
  })
})
