import type { Receipt } from './-api'
import { SALE_STATE_LABEL, saleState } from '../../lib/sale-status'
import { reasonLabel } from './-void-helpers'

type MarkInput = Pick<Receipt, 'status' | 'voidedAt' | 'voidReasonCode' | 'refunded' | 'refundStatus'>

type MarkTitle = 'DIBATALKAN' | 'UANG SUDAH KEMBALI' | 'Uang belum kembali' | 'Refund gagal, hubungi pemilik'

/**
 * The words printed over a receipt that is no longer valid; null for a valid one. A reversed PG sale says
 * UANG SUDAH KEMBALI only once the gateway returned the money; a refund still pending or refused says so plainly, since
 * the customer has not been paid back yet.
 */
export function receiptMarkTitle(r: MarkInput): MarkTitle | null {
  if (r.status !== 'void') return null
  const state = saleState(r)
  if (state === 'refund_pending') return SALE_STATE_LABEL.refund_pending as 'Uang belum kembali'
  if (state === 'refund_failed') return SALE_STATE_LABEL.refund_failed as 'Refund gagal, hubungi pemilik'
  return state === 'refund_done' ? 'UANG SUDAH KEMBALI' : 'DIBATALKAN'
}

/**
 * Banner at the top of a voided or refunded receipt. A thick black border and bold capitals only (no colour, no
 * rotation), so it survives black-and-white thermal printing. Valid receipts render nothing. Every reversed sale
 * keeps "Struk ini tidak berlaku", also while its refund is pending or refused: the sale itself is reversed.
 */
export function ReceiptMark({ receipt }: { receipt: MarkInput }) {
  const title = receiptMarkTitle(receipt)
  if (!title) return null
  const loud = title === 'DIBATALKAN' || title === 'UANG SUDAH KEMBALI'
  return (
    <div
      role="alert"
      data-testid="receipt-mark"
      className="mb-3 border-4 border-black p-2 text-center text-black"
    >
      <p className={loud ? 'text-xl font-bold tracking-wider' : 'text-base font-bold'}>{title}</p>
      <p className="text-xs font-semibold">Struk ini tidak berlaku</p>
      {receipt.voidReasonCode && <p className="text-xs">Alasan: {reasonLabel(receipt.voidReasonCode)}</p>}
      {receipt.voidedAt && (
        <p className="text-xs">
          {new Date(receipt.voidedAt).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })}
        </p>
      )}
    </div>
  )
}
