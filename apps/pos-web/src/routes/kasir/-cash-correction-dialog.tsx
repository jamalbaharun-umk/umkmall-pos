import { Alert, Button, Chip, Dialog, TextField } from '@umkmall/ui'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ActionRow } from '@/components/action-row'
import { MoneyShortcuts } from '@/components/money-shortcuts'
import { formatDate, rupiah } from '@/components/pos-page'
import { notifySuccess, showError } from '@/lib/feedback'
import { readMoney } from '@/lib/money-input'
import { ApproverPinFields, ApproverStatus, useApprovers } from './-approver-fields'
import { loadCashApprovers, sendCorrection } from './-cash-correction-api'
import {
  CASH_CORRECTION_REASONS,
  correctionBody,
  correctionErrors,
  correctionFailureTitle,
  correctionTitle,
  correctionToast,
  describeCorrectionError,
  differenceText,
  needsApprover,
  needsOwnerApprover,
  needsOwnerPin,
  OWNER_PIN_ABOVE,
  SHIFT_CLOSED,
  type CorrectionErrors,
  type CorrectionMode,
  type CorrectionTarget,
} from './-cash-correction'
import { pinDigits } from './-void-helpers'

/**
 * "Batalkan entri" (an entry of a still open shift) and "Koreksi entri" (a closed shift's, through the store cash), UMK-2173.
 * A cancel that pos-api refuses with SHIFT_CLOSED (the shift closed meanwhile) offers Koreksi from the error dialog.
 */
export function CashCorrectionDialog({
  target,
  mode: initialMode,
  onClose,
  onDone,
}: {
  target: CorrectionTarget
  mode: CorrectionMode
  onClose: () => void
  onDone: () => void | Promise<void>
}) {
  const [mode, setMode] = useState(initialMode)
  const [amountText, setAmountText] = useState('')
  const [reasonCode, setReasonCode] = useState('')
  const [note, setNote] = useState('')
  const [pin, setPin] = useState('')
  const [approverId, setApproverId] = useState('')
  const approval = needsApprover(mode)
  const { approvers, reload, list, anyApprover } = useApprovers(approval, loadCashApprovers)
  const [errors, setErrors] = useState<CorrectionErrors>({})
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false) // set synchronously: a double tap sends one request
  // One key per attempt: a retry of the same form is one correction; changing anything makes a new key.
  const [key, setKey] = useState(() => crypto.randomUUID())
  useEffect(() => setKey(crypto.randomUUID()), [mode, amountText, reasonCode, note])

  const read = readMoney(amountText)
  const corrected = mode === 'correct' && read.ok ? read.value : 0
  const pinNeeded = needsOwnerPin(target, mode, corrected)
  // Above Rp100.000 of difference only the owner approves a Koreksi; the admins drop out of the picker.
  const ownerOnly = needsOwnerApprover(target, mode, corrected)
  const shown = ownerOnly ? list.filter((a) => a.kind === 'owner') : list
  const anyShown = shown.some((a) => a.hasPin)
  useEffect(() => {
    if (ownerOnly && approverId && !list.some((a) => a.id === approverId && a.kind === 'owner')) setApproverId('')
  }, [ownerOnly, approverId, list])
  const effect = mode === 'correct' && amountText.trim() && read.ok ? differenceText(target, corrected) : undefined
  const sign = target.direction === 'in' ? '+' : '−'

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    if (inFlight.current) return
    const form = { mode, amountText, reasonCode, note, pin, approverId }
    const local = correctionErrors(form, target)
    setErrors(local)
    if (Object.keys(local).length) return
    inFlight.current = true
    setBusy(true)
    try {
      const res = await sendCorrection({
        data: { type: target.type, id: target.id, mode, key, body: correctionBody(form, target) },
      }).catch(() => ({ ok: false as const, status: 0, error: '', errors: undefined, code: undefined }))
      setPin('')
      if (res.ok) {
        notifySuccess(correctionToast(mode))
        await onDone()
        onClose()
        return
      }
      setErrors((res.errors ?? {}) as CorrectionErrors)
      const shiftClosed = res.code === SHIFT_CLOSED
      showError(
        res,
        {
          action: mode === 'cancel' ? 'membatalkan entri kas' : 'mencatat koreksi',
          title: correctionFailureTitle(mode),
          fallback: 'Entri kas tidak berubah.',
          ...(shiftClosed
            ? { retry: () => setMode('correct'), retryLabel: 'Koreksi' }
            : res.status === 0
              ? { retry: () => void submit() }
              : {}),
        },
        describeCorrectionError,
      )
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title={correctionTitle(mode)}
      size="small"
      closeDisabled={busy}
      keyboardAware
    >
      <form noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pt-2 pb-6">
        <div className="rounded-xl border border-default-primary px-4 py-3">
          <p className="font-medium text-default-primary">{target.label}</p>
          <p className="text-xs text-default-secondary">{formatDate(target.createdAt)}</p>
          <p className="font-semibold tabular-nums text-default-primary">
            {sign}
            {rupiah(target.amount)}
          </p>
        </div>
        {mode === 'cancel' ? (
          <p className="text-sm text-default-secondary">
            Entri tetap tercatat, lalu dibalik dengan entri {target.direction === 'in' ? 'keluar' : 'masuk'}{' '}
            {rupiah(target.amount)} di sesi kasir yang sama.
          </p>
        ) : (
          <>
            <TextField
              label="Jumlah yang benar"
              aria-label="Jumlah yang benar, dalam rupiah"
              prefix="Rp"
              inputMode="text"
              size="large"
              autoFocus
              required
              placeholder="0"
              value={amountText}
              error={errors.amount}
              onChange={(e) => setAmountText(e.target.value)}
            />
            <MoneyShortcuts value={amountText} onChange={setAmountText} />
            <p className="-mt-2 text-xs text-default-secondary">Isi 0 bila uang ini sebenarnya tidak pernah ada.</p>
            <p className="text-sm text-default-secondary">
              Hasil hitung kas sesi kasir ini tidak berubah. Selisihnya masuk ke kas toko hari ini.
            </p>
            {effect && (
              <Alert variant="info" size="small">
                {effect}
              </Alert>
            )}
          </>
        )}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm text-default-secondary">Alasan</legend>
          <div className="flex flex-wrap gap-2">
            {CASH_CORRECTION_REASONS.map((r) => (
              <Chip
                key={r.code}
                className="min-h-11"
                state={reasonCode === r.code ? 'active' : 'default'}
                onClick={() => setReasonCode(r.code)}
              >
                {r.label}
              </Chip>
            ))}
          </div>
          {errors.reasonCode && (
            <p role="alert" className="text-sm text-default-error">
              {errors.reasonCode}
            </p>
          )}
        </fieldset>
        <TextField
          label={reasonCode === 'other' ? 'Catatan (wajib bila Lainnya)' : 'Catatan (boleh kosong)'}
          placeholder="mis. salah tekan nol"
          maxLength={200}
          value={note}
          error={errors.note}
          onChange={(e) => setNote(e.target.value)}
        />
        {approval && (
          <>
            <ApproverStatus approvers={approvers} anyApprover={anyApprover} reload={reload} />
            <p className="text-sm text-default-secondary">
              {ownerOnly
                ? `Selisih di atas ${rupiah(OWNER_PIN_ABOVE)} disetujui pemilik dengan PIN-nya. Pemilik boleh menyetujui koreksinya sendiri.`
                : 'Koreksi sesi kasir yang sudah tutup disetujui admin lain atau pemilik dengan PIN-nya sendiri. Pemilik boleh menyetujui koreksinya sendiri.'}
            </p>
            {ownerOnly && approvers.state === 'ready' && anyApprover && !anyShown && (
              <Alert variant="warning" size="small" role="alert">
                Pemilik belum punya PIN. Minta pemilik membuat PIN di Pengaturan, Keamanan.
              </Alert>
            )}
            <ApproverPinFields
              approvers={approvers}
              list={shown}
              approverId={approverId}
              pin={pin}
              errors={errors}
              onApprover={(v) => {
                setApproverId(v)
                setErrors((x) => ({ ...x, approverId: undefined }))
              }}
              onPin={(v) => {
                setPin(v)
                setErrors((x) => ({ ...x, pin: undefined }))
              }}
            />
          </>
        )}
        {pinNeeded && (
          <div className="flex flex-col gap-1">
            <TextField
              label="PIN pemilik"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={pin}
              error={errors.pin}
              onChange={(e) => setPin(pinDigits(e.target.value))}
            />
            <p className="text-xs text-default-secondary">
              Di atas {rupiah(OWNER_PIN_ABOVE)} perlu PIN pemilik. Pemilik boleh mengetik PIN-nya sendiri.
            </p>
          </div>
        )}
        <ActionRow>
          <Button htmlType="button" type="outline" color="light" width="auto" disabled={busy} onClick={onClose}>
            Batal
          </Button>
          <Button htmlType="submit" width="auto" isLoading={busy} disabled={busy || (approval && (approvers.state !== 'ready' || !anyShown))}>
            {mode === 'cancel' ? 'Batalkan entri' : 'Simpan koreksi'}
          </Button>
        </ActionRow>
      </form>
    </Dialog>
  )
}
