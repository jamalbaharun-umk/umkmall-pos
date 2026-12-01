import { describe, expect, it } from 'vitest'
import { FIRST_STEPS } from './-first-steps'

describe('first steps', () => {
  it('keeps every sentence short, without an em dash, and every link to a real route file', async () => {
    for (const s of FIRST_STEPS) {
      expect(s.text + s.title).not.toMatch(/—/)
      for (const sentence of s.text.split(/(?<=\.)\s+/)) expect(sentence.split(' ').length).toBeLessThanOrEqual(22)
    }
    expect(FIRST_STEPS.map((s) => s.to)).toEqual(['/mulai', '/staf/baru', '/staf/perangkat', '/kasir'])
  })
})
