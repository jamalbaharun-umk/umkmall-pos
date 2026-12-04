import { describe, expect, it } from 'vitest'
import { offlineSafe, REPORT_OFFLINE } from './-offline'

describe('offlineSafe', () => {
  it('answers a network failure as the offline result, never a throw', async () => {
    await expect(offlineSafe(Promise.reject(new TypeError('Failed to fetch')), () => true)).resolves.toEqual({
      ok: false,
      status: 0,
      error: REPORT_OFFLINE,
    })
    await expect(offlineSafe(Promise.reject(new Error('boom')), () => false)).resolves.toMatchObject({ error: REPORT_OFFLINE })
  })

  it('passes answers and other errors through', async () => {
    await expect(offlineSafe(Promise.resolve({ ok: true, data: 1 }), () => true)).resolves.toEqual({ ok: true, data: 1 })
    await expect(offlineSafe(Promise.reject(new Error('boom')), () => true)).rejects.toThrow('boom')
  })
})
