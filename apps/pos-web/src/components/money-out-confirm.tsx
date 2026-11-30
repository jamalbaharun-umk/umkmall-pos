import { Alert, Button, CheckBox } from '@umkmall/ui/primitives'
import { useState, type ReactNode } from 'react'
import { ActionRow } from '@/components/action-row'
import { rupiah } from '@/lib/rupiah'
import { BIG_AMOUNT, needsExtraCheck } from '@/lib/money-out'

/**
 * Design 50's confirm step for money going out: the amount large, one sentence on where it goes and what is left,
 * "Ubah jumlah" (back to the form, nothing sent) and "Ya, …" (sends). Above Rp10.000.000 the send button waits for
 * the "sudah saya periksa" tick. Shown in place of the form inside the screen's own dialog.
 */
export function MoneyOutConfirm({
  amount,
  children,
  confirmLabel,
  busy,
  onConfirm,
  onBack,
}: {
  amount: number
  /** Where the money goes and what is left, one or two short sentences. */
  children: ReactNode
  confirmLabel: string
  busy: boolean
  onConfirm: () => void
  onBack: () => void
}) {
  const big = needsExtraCheck(amount)
  const [checked, setChecked] = useState(false)
  return (
    <div className="flex flex-col gap-4">
      <p className="text-center text-3xl font-bold tabular-nums text-default-primary" aria-live="polite">
        {rupiah(amount)}
      </p>
      <div className="text-sm text-default-secondary">{children}</div>
      {big && (
        <>
          <Alert variant="warning" size="small">
            Jumlahnya di atas {rupiah(BIG_AMOUNT)}. Periksa sekali lagi jumlah nolnya.
          </Alert>
          <CheckBox
            label={`Jumlahnya benar: ${rupiah(amount)}`}
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
          />
        </>
      )}
      <ActionRow>
        <Button htmlType="button" type="outline" color="light" width="auto" disabled={busy} onClick={onBack}>
          Ubah jumlah
        </Button>
        <Button htmlType="button" width="auto" isLoading={busy} disabled={busy || (big && !checked)} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </ActionRow>
    </div>
  )
}
