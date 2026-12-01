import type { Result } from './-api'

// R9 a7-03 follow-up (PR 217 and 219 reviews): "Nolkan stok produk dan nyalakan" writes a stock count, then approves
// it. If the approval's answer is lost, the count is read again first: an approval that went through counts as done.
// Otherwise the draft count is deleted so nothing is left behind; if even that fails, the owner is told to check
// Hitung stok.

export const ZERO_NOTE = 'Stok produk dinolkan untuk "Kurangi stok bahan setiap terjual"'
export const ZERO_REASON = 'Dijual dari bahan resep'
export const ZERO_UNDONE = 'Stok produk belum dinolkan. Hitung stok tadi sudah dibatalkan, jadi tidak ada yang berubah.'
/** Code of the one failure that leaves a draft behind; `describeError` gives it its own text. */
export const ZERO_LEFT_BEHIND = 'zero_stock_draft_left'

type Send = <T>(path: string, method: string, body?: unknown) => Promise<Result<T>>

export async function zeroStock(send: Send, productId: string): Promise<Result<undefined>> {
  const made = await send<{ id: string }>('/stock-opnames', 'POST', {
    note: ZERO_NOTE,
    lines: [{ productId, countedQty: 0, reason: ZERO_REASON }],
  })
  if (!made.ok) return made
  const path = `/stock-opnames/${encodeURIComponent(made.data.id)}`
  const approved = await send<unknown>(`${path}/approve`, 'POST')
  if (approved.ok) return { ok: true, data: undefined }
  // The approval may have gone through with its answer lost (no signal): read the count before deleting anything.
  const now = await send<{ status?: string }>(path, 'GET')
  if (now.ok && now.data?.status === 'approved') return { ok: true, data: undefined }
  const removed = await send<unknown>(path, 'DELETE')
  if (removed.ok) return { ...approved, error: ZERO_UNDONE }
  return { ok: false, status: approved.status, code: ZERO_LEFT_BEHIND, error: ZERO_UNDONE }
}
