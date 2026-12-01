import { Alert, Button, Select, Spinner, TextField } from '@umkmall/ui/primitives'
import { Link } from '@tanstack/react-router'
import { useCallback, useEffect, useState } from 'react'
import { useCan, useIsOwner } from '@/components/shell'
import { loadOwnPin } from './-online-api'
import { OwnerPinStep } from './-owner-pin-step'
import { type ApproversAnswer, loadApprovers } from './-void-api'
import { approverOptions, pinDigits, withoutPinText, type Approver } from './-void-helpers'

export type Approvers = { state: 'loading' } | { state: 'error'; error: string } | { state: 'ready'; list: Approver[] }

/**
 * Who can approve (name, has a PIN, locked until): read when `open` turns true, and again by `reload`. `load` is the
 * list of a gate that needs a second person (the kasbon correction's); the void's by default.
 */
export function useApprovers(open: boolean, load: () => Promise<ApproversAnswer> = loadApprovers) {
  const [approvers, setApprovers] = useState<Approvers>({ state: 'loading' })
  const reload = useCallback(() => {
    setApprovers({ state: 'loading' })
    load().then(
      (r) => setApprovers(r.ok ? { state: 'ready', list: r.approvers } : { state: 'error', error: r.error }),
      () => setApprovers({ state: 'error', error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }),
    )
  }, [load])
  useEffect(() => {
    if (open) reload()
  }, [open, reload])
  const list = approvers.state === 'ready' ? approvers.list : []
  return { approvers, reload, list, anyApprover: list.some((a) => a.hasPin) }
}

/** The state of the approver list as the void and refund-retry dialogs show it: loading, error with a retry, no approver. */
export function ApproverStatus({ approvers, anyApprover, reload }: { approvers: Approvers; anyApprover: boolean; reload: () => void }) {
  const isOwner = useIsOwner()
  return (
    <>
      {approvers.state === 'loading' && (
        <div className="flex items-center gap-2 text-sm text-default-secondary" role="status">
          <Spinner /> Memuat daftar admin…
        </div>
      )}
      {approvers.state === 'error' && (
        <Alert
          variant="danger"
          size="small"
          role="alert"
          action={
            <Button type="outline" color="light" size="small" width="auto" onClick={reload}>
              Coba lagi
            </Button>
          }
        >
          {approvers.error}
        </Alert>
      )}
      {approvers.state === 'ready' && !anyApprover && isOwner && <OwnerPinStep onDone={reload} />}
      {/* a3-12: an admin without a PIN is not offered; the owner is told who still needs one, and where to set it. */}
      {approvers.state === 'ready' && anyApprover && isOwner && withoutPinText(approvers.list) && (
        <p className="text-xs text-default-secondary">
          {withoutPinText(approvers.list)}{' '}
          <Link to="/staf" className="underline">
            Atur di Staf
          </Link>
        </p>
      )}
      {approvers.state === 'ready' && !anyApprover && !isOwner && (
        <Alert variant="warning" size="small" role="alert">
          Belum ada PIN pemilik atau admin. Pemilik perlu membuat PIN dulu, lalu struk bisa dibatalkan.
        </Alert>
      )}
    </>
  )
}

type FieldProps = {
  approvers: Approvers
  list: Approver[]
  approverId: string
  pin: string
  errors: { approverId?: string; pin?: string }
  onApprover: (id: string) => void
  onPin: (pin: string) => void
}

/** The 6-digit PIN field. The PIN is never stored beyond the parent's state. */
export function PinField({ pin, error, onPin, label = 'PIN admin (6 angka)', disabled }: { pin: string; error?: string; onPin: (pin: string) => void; label?: string; disabled?: boolean }) {
  return (
    <TextField
      label={label}
      type="password"
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      value={pin}
      onChange={(e) => onPin(pinDigits(e.target.value))}
      error={error}
      disabled={disabled}
    />
  )
}

/** The approver picker and the 6-digit PIN field. */
export function ApproverPinFields({ approvers, list, approverId, pin, errors, onApprover, onPin }: FieldProps) {
  return (
    <>
      <Select
        label="Admin yang menyetujui"
        options={approverOptions(list)}
        value={approverId}
        onValueChange={onApprover}
        placeholder="Pilih pemilik atau admin"
        emptyMessage="Belum ada admin"
        disabled={approvers.state !== 'ready'}
        error={errors.approverId}
      />
      <PinField pin={pin} error={errors.pin} onPin={onPin} />
      <p className="-mt-2 text-xs text-default-secondary">
        Minta admin mengetik PIN di perangkat ini. PIN tidak ditampilkan dan tidak disimpan. Salah 5 kali mengunci admin
        itu 5 menit.
      </p>
    </>
  )
}

/**
 * a3-12: an admin who may approve voids but has no PIN yet is reminded on the till, once per visit, with the way to
 * make one. Nothing shows while the answer is unknown or when it fails.
 */
export function AdminPinReminder() {
  const owner = useIsOwner()
  const approves = useCan('sales.void')
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    if (owner || !approves) return
    let live = true
    loadOwnPin().then(
      (p) => live && setMissing(p !== null && !p.hasPin),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [owner, approves])
  if (!missing) return null
  return (
    <Alert variant="warning" size="small" role="status">
      Anda belum punya PIN persetujuan, jadi belum bisa menyetujui pembatalan struk.{' '}
      <Link to="/pengaturan/keamanan" className="underline">
        Buat PIN
      </Link>
    </Alert>
  )
}
