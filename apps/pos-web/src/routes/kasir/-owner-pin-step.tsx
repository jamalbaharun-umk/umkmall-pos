import { Alert, Button, Dialog, TextField } from '@lapak/ui/primitives'
import { useRef, useState, type FormEvent } from 'react'
import { ActionRow } from '@/components/action-row'
import { OwnerCodeDialog } from '@/components/owner-code-dialog'
import { notifySuccess, showError } from '@/lib/feedback'
import { replaceForgottenPin } from '../pengaturan/-keamanan-api'
import { failureOf, pinDigits, pinSetErrors } from './-void-helpers'

/**
 * Design 40: "Perlu PIN pemilik". The owner meets this the first time a PIN is needed (a void, a correction), not at
 * sign-in: the PIN form opens right here; a sign-in older than 5 minutes first signs in again with Google (plan
 * 2026-12-11-009), back on the till, and the owner opens this step again.
 * Only the owner sees the button; anyone else is told the owner has to do it.
 */
export function OwnerPinStep({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<'closed' | 'code' | 'pin'>('closed')
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<Partial<Record<'pin' | 'confirm', string>>>({})
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)

  const close = () => {
    setStep('closed')
    setPin('')
    setConfirm('')
    setErrors({})
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (lock.current) return
    const bad = pinSetErrors({ pin, confirm, currentPin: '' }, false)
    setErrors(bad)
    if (Object.keys(bad).length > 0) return
    lock.current = true
    setBusy(true)
    const r = await replaceForgottenPin({ data: { pin } }).catch(() => null)
    lock.current = false
    setBusy(false)
    setPin('')
    setConfirm('')
    if (!r) return showError({ status: 0 }, 'menyimpan PIN')
    if (r.ok) {
      notifySuccess('PIN pemilik disimpan')
      close()
      onDone()
      return
    }
    // No sign-in in the last 5 minutes: sign in again with Google, back on the till.
    if (r.fresh) return setStep('code')
    setErrors({ pin: r.failure.errors.pin })
    showError(failureOf(r.failure), 'menyimpan PIN')
  }

  return (
    <>
      <div className="flex flex-col gap-3">
        <Alert variant="warning" size="small" role="alert">
          <strong className="block">Perlu PIN pemilik</strong>
          PIN ini menjaga pembatalan struk dan koreksi. Buat PIN 6 angka. Bila diminta, masuk lagi dengan akun Google pemilik dulu.
        </Alert>
        <Button type="primary" color="primary" className="min-h-11" onClick={() => setStep('pin')}>
          Buat PIN pemilik
        </Button>
      </div>
      <OwnerCodeDialog
        open={step === 'code'}
        title="Masuk lagi untuk membuat PIN"
        intro="Supaya hanya pemilik yang bisa membuat PIN, masuk lagi dengan akun Google pemilik. Setelah itu buka langkah ini lagi dan buat PIN dalam 5 menit."
        onClose={close}
        returnTo="kasir"
      />
      <Dialog open={step === 'pin'} onOpenChange={(o) => !o && !busy && close()} title="Buat PIN pemilik" size="small" centered>
        <form noValidate onSubmit={submit} className="flex flex-col gap-4 px-6 pt-2 pb-6">
          <TextField
            label="PIN baru (6 angka)"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={pin}
            onChange={(e) => {
              setPin(pinDigits(e.target.value))
              setErrors((x) => ({ ...x, pin: undefined }))
            }}
            error={errors.pin}
            autoFocus
          />
          <TextField
            label="Ulangi PIN baru"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={confirm}
            onChange={(e) => {
              setConfirm(pinDigits(e.target.value))
              setErrors((x) => ({ ...x, confirm: undefined }))
            }}
            error={errors.confirm}
          />
          <ActionRow>
            <Button type="outline" color="light" width="auto" disabled={busy} onClick={close}>
              Batal
            </Button>
            <Button htmlType="submit" width="auto" isLoading={busy}>
              Simpan PIN
            </Button>
          </ActionRow>
        </form>
      </Dialog>
    </>
  )
}
