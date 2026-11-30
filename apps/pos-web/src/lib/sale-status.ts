// UMK-2157/2158, design 57: ONE word per state of a paid sale, everywhere it is named (list, receipt, refund panel).
// Cash and other till money is cancelled ("Dibatalkan"); a gateway payment is refunded, and until the money is back
// the customer is not paid back, so it never says "dikembalikan" early.

export type SaleState = 'completed' | 'cancelled' | 'refund_pending' | 'refund_done' | 'refund_failed'

export const SALE_STATE_LABEL: Record<SaleState, string> = {
  completed: 'Selesai',
  cancelled: 'Dibatalkan',
  refund_pending: 'Uang belum kembali',
  refund_done: 'Uang sudah kembali',
  refund_failed: 'Refund gagal, hubungi pemilik',
}

/** F3-01: the owner is the one to call, so the owner reads "Refund gagal" without being told to call themselves. */
export function saleStateLabel(state: SaleState, owner: boolean): string {
  return owner && state === 'refund_failed' ? 'Refund gagal' : SALE_STATE_LABEL[state]
}

export const SALE_STATE_TONE: Record<SaleState, 'success' | 'neutral' | 'warning' | 'danger'> = {
  completed: 'success',
  cancelled: 'neutral',
  refund_pending: 'warning',
  refund_done: 'success',
  refund_failed: 'danger',
}

export function saleState(r: {
  status?: string
  refunded?: boolean
  refundStatus?: 'pending' | 'succeeded' | 'failed' | null
}): SaleState {
  if (r.status !== 'void') return 'completed'
  if (r.refundStatus === 'pending') return 'refund_pending'
  if (r.refundStatus === 'failed') return 'refund_failed'
  if (r.refunded || r.refundStatus === 'succeeded') return 'refund_done'
  return 'cancelled'
}
