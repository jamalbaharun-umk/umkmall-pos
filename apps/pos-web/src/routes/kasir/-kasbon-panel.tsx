import { Alert, Button, Spinner, TextField } from '@umkmall/ui/primitives'
import { useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { rupiah } from '@/components/pos-page'
import type { CreditLimitRefusal, MemberCredit } from './-api'
import { asOfText } from './-credit-cache'
import { debtWarning, newKasbon } from './-kasbon'
import { pinDigits } from './-void-helpers'

// Design 60 screens 1 and 3 (UMK-2166/2167): the kasbon summary that sits above the fields, and "Melewati batas
// utang", where the owner's PIN lets the kasbon through.

export type CreditState = { state: 'idle' } | { state: 'loading' } | { state: 'error' } | { state: 'ready'; credit: MemberCredit; cached?: boolean; asOf?: string }

/** "Kasbon baru" and "Total utang jadi", first in the sheet so the Simpan button never covers them. */
export function KasbonSummary({ due, downPayment, credit }: { due: number; downPayment: number; credit: CreditState }) {
  const kasbon = newKasbon(due, downPayment)
  return (
    <dl className="space-y-1 rounded-ds-xl border border-default-primary p-3 text-sm [@media(max-height:799px)]:space-y-0.5 [@media(max-height:799px)]:py-1.5" aria-label="Ringkasan kasbon">
      <div className="flex justify-between gap-3 font-bold">
        <dt>Kasbon baru</dt>
        <dd className="text-default-brand tabular-nums">{rupiah(kasbon)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-default-secondary">Total utang jadi</dt>
        <dd className="tabular-nums">
          {credit.state === 'ready' ? (
            rupiah(credit.credit.owed + kasbon)
          ) : credit.state === 'loading' ? (
            <Spinner label="Memuat utang pelanggan" />
          ) : credit.state === 'idle' ? (
            // g68L-01: no customer yet is not a load failure.
            <span className="text-default-secondary">Pilih pelanggan dulu</span>
          ) : (
            'Belum bisa dimuat'
          )}
        </dd>
      </div>
    </dl>
  )
}

/** The earlier debt, as a warning that never blocks; the summary's load failure, said once. */
export function DebtNotice({ credit, onRetry }: { credit: CreditState; onRetry: () => void }) {
  if (credit.state === 'error')
    return (
      <Alert
        variant="warning"
        size="small"
        action={
          <Button type="outline" color="light" size="small" width="auto" onClick={onRetry}>
            Coba lagi
          </Button>
        }
      >
        Utang pelanggan belum bisa dimuat. Kasbon tetap bisa disimpan.
      </Alert>
    )
  const text = credit.state === 'ready' ? debtWarning(credit.credit, rupiah) : null
  const asOf = credit.state === 'ready' && credit.cached ? asOfText(credit.asOf) : null
  return text || asOf ? (
    <>
      {text && (
        <Alert variant="warning" size="small">
          {text}
        </Alert>
      )}
      {asOf && <p className="text-xs text-default-secondary">{asOf}</p>}
    </>
  ) : null
}

/** "Pak Joko melewati batas utang": the limit, the debt, this kasbon, what is still allowed, and the owner's PIN. */
export function LimitScreen({
  memberName,
  refusal,
  busy,
  pinError,
  offline = false,
  onApprove,
  onShrink,
  onBack,
  onCash,
}: {
  memberName: string
  refusal: CreditLimitRefusal
  busy: boolean
  pinError?: string
  /** No signal: the PIN cannot be checked now, so the sale is kept and the PIN is asked when it is sent. */
  offline?: boolean
  onApprove: (pin: string) => void
  onShrink: () => void
  onBack: () => void
  /** r8-04: "Ubah jadi tunai" from the first screen, when the store has a cash method. */
  onCash?: () => void
}) {
  const [pin, setPin] = useState('')
  const [localError, setLocalError] = useState<string>()
  const error = localError ?? pinError
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (offline) return onApprove('')
        if (pin.length !== 6) return setLocalError('PIN pemilik 6 angka.')
        setLocalError(undefined)
        onApprove(pin)
      }}
    >
      <h2 className="text-lg font-bold text-default-primary">{memberName} melewati batas utang</h2>
      <dl className="space-y-1 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-default-secondary">Batas utang</dt>
          <dd className="text-xl font-bold tabular-nums">{rupiah(refusal.limit)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-default-secondary">Sudah berutang</dt>
          <dd className="tabular-nums">{rupiah(refusal.owed)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-default-secondary">Kasbon ini</dt>
          <dd className="tabular-nums">{rupiah(refusal.amount)}</dd>
        </div>
      </dl>
      <p className="text-sm font-semibold">
        {refusal.maxAllowed > 0
          ? `Paling banyak boleh ${rupiah(refusal.maxAllowed)} lagi.`
          : 'Pelanggan ini sudah mencapai batasnya.'}
      </p>
      {offline ? (
        <p className="text-sm text-default-secondary">
          Tidak ada sinyal, PIN pemilik belum bisa diperiksa. Simpan kasbon ini di HP; pemilik mengetik PIN saat penjualan
          terkirim.
        </p>
      ) : (
        <p className="text-sm text-default-secondary">Minta pemilik mengetik PIN di perangkat ini. PIN tidak ditampilkan.</p>
      )}
      {!offline && (
      <TextField
        label="PIN pemilik"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        value={pin}
        error={error}
        disabled={busy}
        onChange={(e) => {
          setPin(pinDigits(e.target.value).slice(0, 6))
          setLocalError(undefined)
        }}
      />
      )}
      <ActionRow>
        {onCash && (
          <Button width="auto" type="outline" color="light" disabled={busy} onClick={onCash}>
            Ubah jadi tunai
          </Button>
        )}
        {refusal.maxAllowed > 0 ? (
          <Button width="auto" type="outline" color="light" disabled={busy} onClick={onShrink}>
            Kasbon maks {rupiah(refusal.maxAllowed)}
          </Button>
        ) : (
          <Button width="auto" type="outline" color="light" disabled={busy} onClick={onBack}>
            Kembali
          </Button>
        )}
        <Button width="auto" htmlType="submit" isLoading={busy}>
          {offline ? 'Simpan, PIN saat terkirim' : 'Setujui dengan PIN'}
        </Button>
      </ActionRow>
    </form>
  )
}
