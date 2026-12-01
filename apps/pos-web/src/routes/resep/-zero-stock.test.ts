import { describe, expect, it } from 'vitest'
import { describeError } from '../../lib/describe-error'
import type { Result } from './-api'
import { ZERO_LEFT_BEHIND, ZERO_UNDONE, zeroStock } from './-zero-stock'

/** A fake pos-api: answers by "METHOD path", records every call. */
function fake(answers: Record<string, Result<unknown>>) {
  const calls: string[] = []
  const send = async <T,>(path: string, method: string): Promise<Result<T>> => {
    calls.push(`${method} ${path}`)
    return (answers[`${method} ${path}`] ?? { ok: true, data: undefined }) as Result<T>
  }
  return { send, calls }
}
const made = { 'POST /stock-opnames': { ok: true as const, data: { id: 'op1' } } }

describe('zeroing a product stock before deduct-on-sale (PR 217 review)', () => {
  it('writes the count and approves it', async () => {
    const f = fake(made)
    expect(await zeroStock(f.send, 'p1')).toEqual({ ok: true, data: undefined })
    expect(f.calls).toEqual(['POST /stock-opnames', 'POST /stock-opnames/op1/approve'])
  })

  it('deletes the draft count when the approval fails, and says nothing changed', async () => {
    const f = fake({ ...made, 'POST /stock-opnames/op1/approve': { ok: false, status: 409, error: 'Sudah disetujui' } })
    const r = await zeroStock(f.send, 'p1')
    expect(f.calls).toEqual(['POST /stock-opnames', 'POST /stock-opnames/op1/approve', 'GET /stock-opnames/op1', 'DELETE /stock-opnames/op1'])
    expect(r).toEqual({ ok: false, status: 409, error: ZERO_UNDONE })
  })

  it('names the leftover draft when even the delete fails', async () => {
    const f = fake({
      ...made,
      'POST /stock-opnames/op1/approve': { ok: false, status: 0, error: 'x' },
      'DELETE /stock-opnames/op1': { ok: false, status: 0, error: 'x' },
    })
    const r = await zeroStock(f.send, 'p1')
    expect(r).toMatchObject({ ok: false, code: ZERO_LEFT_BEHIND })
    const d = describeError(r, 'Gagal')
    expect(d.what).toBe('Belum pasti stok produk sudah dinolkan.')
    expect(d.todo).toContain('Cek Hitung stok')
    expect(d.code).toBe('ZERO_STOCK_DRAFT_LEFT')
  })

  it('counts an approval whose answer was lost as done, and never deletes it (PR 219 review)', async () => {
    const f = fake({
      ...made,
      'POST /stock-opnames/op1/approve': { ok: false, status: 0, error: 'x' },
      'GET /stock-opnames/op1': { ok: true, data: { status: 'approved' } },
    })
    expect(await zeroStock(f.send, 'p1')).toEqual({ ok: true, data: undefined })
    expect(f.calls).not.toContain('DELETE /stock-opnames/op1')
  })

  it('deletes the draft when the re-read shows it still a draft', async () => {
    const f = fake({
      ...made,
      'POST /stock-opnames/op1/approve': { ok: false, status: 0, error: 'x' },
      'GET /stock-opnames/op1': { ok: true, data: { status: 'draft' } },
    })
    expect(await zeroStock(f.send, 'p1')).toMatchObject({ ok: false, status: 0, error: ZERO_UNDONE })
    expect(f.calls).toContain('DELETE /stock-opnames/op1')
  })

  it('stops at once when the count cannot be written', async () => {
    const f = fake({ 'POST /stock-opnames': { ok: false, status: 403, error: 'Tidak boleh' } })
    expect(await zeroStock(f.send, 'p1')).toMatchObject({ ok: false, status: 403 })
    expect(f.calls).toEqual(['POST /stock-opnames'])
  })
})
