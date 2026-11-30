import { describe, expect, it } from 'vitest'
import { reasonPayload, reasonProblem } from './-difference-reason'

describe('difference reason', () => {
  it('is not asked when the count is exact', () => {
    expect(reasonProblem(false, { reason: null, note: '' })).toBeNull()
    expect(reasonPayload(false, { reason: 'miscount', note: '' })).toEqual({})
  })
  it('is required when the count is off', () => {
    expect(reasonProblem(true, { reason: null, note: '' })).toBe('Pilih alasan selisih')
    expect(reasonProblem(true, { reason: 'miscount', note: '' })).toBeNull()
  })
  it('needs words for "Lainnya", sent trimmed', () => {
    expect(reasonProblem(true, { reason: 'other', note: '  ' })).toBe('Tulis alasan selisihnya')
    expect(reasonPayload(true, { reason: 'other', note: ' uang jajan ' })).toEqual({ differenceReason: 'other', differenceNote: 'uang jajan' })
  })
})
