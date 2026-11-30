import { Button, Dialog, OtpInput, TextField } from '@umkmall/ui/primitives'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ActionRow } from '@/components/action-row'
import { showError } from '@/lib/feedback'
import { requestStepUpCode, verifyStepUpCode, type StepUpFailure } from '@/routes/-step-up-api'

const RESEND_SECONDS = 45

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/**
 * UMK-2121: "Kode WhatsApp" for the owner's first PIN or a forgotten one. The owner types the WhatsApp number of the
 * UMKMall account, gets a code, and types it; a right code makes the session fresh for 5 minutes and `onVerified`
 * runs (the page then shows its PIN form). A code that does not arrive can be sent again after a countdown.
 */
export function OwnerCodeDialog({
  open,
  title,
  intro,
  onClose,
  onVerified,
}: {
  open: boolean
  title: string
  intro: string
  onClose: () => void
  onVerified: () => void
}) {
  const [step, setStep] = useState<'phone' | 'otp'>('phone')
  const [phone, setPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [otpLength, setOtpLength] = useState(6)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [resendIn, setResendIn] = useState(0)
  const lock = useRef(false)

  useEffect(() => {
    if (resendIn <= 0) return
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [resendIn])
  useEffect(() => {
    if (open) return
    setStep('phone')
    setOtp('')
    setError(undefined)
    setResendIn(0)
  }, [open])

  function refused(f: StepUpFailure, field: 'phone' | 'otp', action: string, retry: () => void) {
    if (f.status === 422 || f.status === 403) {
      const msg = f.errors?.[field] ?? f.error
      if (msg) return setError(msg)
    }
    showError(f, { action, retry })
  }

  async function send() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError(undefined)
    try {
      const r = await requestStepUpCode({ data: { phone } })
      if (!r.ok) return refused(r, 'phone', 'mengirim kode', () => void send())
      setOtpLength(r.otpLength)
      setOtp('')
      setStep('otp')
      setResendIn(RESEND_SECONDS)
    } catch (e) {
      showError(e, { action: 'mengirim kode', retry: () => void send() })
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function verify(code: string) {
    if (lock.current || code.length < otpLength) return
    lock.current = true
    setBusy(true)
    setError(undefined)
    try {
      const r = await verifyStepUpCode({ data: { phone, otp: code } })
      if (!r.ok) {
        setOtp('')
        return refused(r, 'otp', 'memeriksa kode', () => void verify(code))
      }
      onVerified()
    } catch (e) {
      showError(e, { action: 'memeriksa kode', retry: () => void verify(code) })
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const submitPhone = (e: FormEvent) => {
    e.preventDefault()
    void send()
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()} title={title} size="small" centered>
      <div className="flex flex-col gap-4 px-6 pt-2 pb-6">
        {/* The intro only leads to the number; the code step drops it so the code and its buttons fit a phone held sideways (360 px tall). */}
        {step === 'phone' && <p className="text-sm text-default-secondary">{intro}</p>}
        {step === 'phone' ? (
          <form onSubmit={submitPhone} noValidate className="flex flex-col gap-4">
            <TextField
              label="Nomor WhatsApp akun UMKMall"
              type="tel"
              inputMode="numeric"
              autoComplete="tel"
              placeholder="081234567890"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value.replace(/[^0-9+ -]/g, ''))
                setError(undefined)
              }}
              error={error}
              maxLength={20}
              disabled={busy}
              autoFocus
            />
            <ActionRow>
              <Button type="outline" color="light" size="small" width="auto" disabled={busy} onClick={onClose}>
                Batal
              </Button>
              <Button
                htmlType="submit"
                type="primary"
                color="primary"
                size="small"
                width="auto"
                isLoading={busy}
                disabled={busy || phone.replace(/\D/g, '').length < 8}
              >
                Kirim kode
              </Button>
            </ActionRow>
          </form>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-default-primary">
              Kode {otpLength} digit dikirim ke WhatsApp <span className="font-semibold whitespace-nowrap">{phone}</span>.
            </p>
            <OtpInput
              aria-label="Kode verifikasi"
              className="w-full [&>div:has(>input)]:flex [&>div:has(>input)]:w-full [&>div:has(>input)]:justify-center [&>div:has(>input)>span]:w-auto [&>div:has(>input)>span]:min-w-0 [&>div:has(>input)>span]:max-w-11 [&>div:has(>input)>span]:flex-1"
              length={otpLength}
              value={otp}
              onChange={(v) => {
                setOtp(v)
                setError(undefined)
              }}
              onComplete={(v) => void verify(v)}
              error={error}
              disabled={busy}
              autoFocus
            />
            {resendIn > 0 ? (
              <p className="text-sm text-default-secondary">
                Kode belum masuk? Kirim ulang dalam <span className="font-semibold text-default-brand">{mmss(resendIn)}</span>
              </p>
            ) : (
              <Button type="text" size="small" width="auto" disabled={busy} onClick={() => void send()}>
                Kode belum masuk? Kirim ulang
              </Button>
            )}
            <ActionRow>
              <Button type="outline" color="light" size="small" width="auto" disabled={busy} onClick={onClose}>
                Batal
              </Button>
              <Button
                type="primary"
                color="primary"
                size="small"
                width="auto"
                isLoading={busy}
                disabled={busy || otp.length < otpLength}
                onClick={() => void verify(otp)}
              >
                Periksa kode
              </Button>
            </ActionRow>
          </div>
        )}
      </div>
    </Dialog>
  )
}
