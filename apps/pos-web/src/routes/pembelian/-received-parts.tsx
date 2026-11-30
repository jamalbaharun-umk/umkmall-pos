import { Alert, Button, Dialog, SegmentedControl, TextField } from '@umkmall/ui/primitives'
import { useRef, useState, type FormEvent } from 'react'
import { ActionRow } from '@/components/action-row'
import { rupiah } from '@/components/pos-page'
import { notifySuccess, showError } from '@/lib/feedback'
import { openShift } from '../kasir/-api'
import { saveSupplier, type Supplier } from './-api'
import { PAY_SOURCES, type PaySource } from './-debt'
import { type Drawer, needsShift, type PayChoice, unpaidOf } from './-received'

/** "Tambah pemasok baru" without leaving the purchase (feature 61): a name is enough, the phone is optional. */
export function SupplierDialog({
  open,
  onClose,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  onSaved: (s: Supplier) => void
}) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    e.stopPropagation() // the purchase form around the portal must not submit too
    if (lock.current) return
    if (!name.trim()) return setError('Nama pemasok wajib diisi')
    lock.current = true
    setBusy(true)
    try {
      const res = await saveSupplier({ data: { name: name.trim(), phone: phone.trim() || null, address: null } })
      if (!res.ok) {
        setError(res.errors?.name)
        return showError(res, 'menambah pemasok')
      }
      notifySuccess(`Pemasok ${name.trim()} ditambahkan`)
      onSaved({ id: res.id!, name: name.trim(), phone: phone.trim() || null, address: null })
      setName('')
      setPhone('')
    } catch (err) {
      showError(err, 'menambah pemasok')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()} title="Pemasok baru" size="small">
      <form noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pb-6">
        <TextField
          label="Nama"
          required
          autoFocus
          maxLength={100}
          value={name}
          error={error}
          onChange={(e) => {
            setName(e.target.value)
            setError(undefined)
          }}
        />
        <TextField
          label="Telepon (boleh kosong)"
          inputMode="tel"
          maxLength={30}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <ActionRow>
          <Button htmlType="button" type="outline" color="light" width="auto" disabled={busy} onClick={onClose}>
            Batal
          </Button>
          <Button htmlType="submit" width="auto" isLoading={busy}>
            Simpan dan pilih
          </Button>
        </ActionRow>
      </form>
    </Dialog>
  )
}

const PAID_OPTIONS = [
  { value: 'lunas', label: 'Lunas' },
  { value: 'later', label: 'Bayar nanti' },
]

/**
 * The payment step of "Simpan pembelian" (feature 61): Lunas from the till's drawer by default; a drawer payment with
 * no open shift offers "Buka shift" first (unless pos-api opens the solo owner's shift itself), or paying outside it.
 */
export function PaymentStep({
  total,
  pay,
  onPay,
  drawer,
  onDrawer,
  dueDate,
  onDueDate,
  dueError,
}: {
  total: number
  pay: PayChoice
  onPay: (p: PayChoice) => void
  drawer: Drawer
  onDrawer: (d: Drawer) => void
  dueDate: string
  onDueDate: (v: string) => void
  dueError?: string
}) {
  const [cash, setCash] = useState('0')
  const [opening, setOpening] = useState(false)
  const shiftFirst = needsShift(pay, drawer)
  const sources = drawer.canUse ? PAY_SOURCES : PAY_SOURCES.filter((s) => s.value === 'outside')

  async function open() {
    const openingCash = Number(cash.replace(/\D/g, '') || '0')
    setOpening(true)
    try {
      const res = await openShift({ data: openingCash })
      if (!res.ok) return showError(res, 'membuka shift')
      notifySuccess('Shift dibuka')
      onDrawer({ ...drawer, open: true })
    } catch (err) {
      showError(err, 'membuka shift')
    } finally {
      setOpening(false)
    }
  }

  return (
    <div className="space-y-4">
      <dl className="grid gap-2 text-base">
        <div className="flex justify-between gap-4">
          <dt>Total pembelian</dt>
          <dd className="font-bold tabular-nums">{rupiah(total)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt>Belum dibayar</dt>
          <dd className="tabular-nums">{rupiah(unpaidOf(pay, total))}</dd>
        </div>
      </dl>
      <SegmentedControl
        aria-label="Pembayaran"
        options={PAID_OPTIONS}
        value={pay.lunas ? 'lunas' : 'later'}
        onChange={(v) => onPay({ ...pay, lunas: v === 'lunas' })}
      />
      {pay.lunas ? (
        <div className="flex flex-col gap-2">
          <span id="dibayar-dari" className="text-sm text-default-secondary">
            Dibayar dari
          </span>
          <SegmentedControl
            aria-labelledby="dibayar-dari"
            options={sources}
            value={pay.source}
            onChange={(v) => onPay({ ...pay, source: v as PaySource })}
          />
          {shiftFirst && (
            <div className="space-y-3">
              <Alert variant="warning" size="small">
                Belum ada shift terbuka. Buka shift dulu agar bisa membayar dari laci.
              </Alert>
              <TextField
                label="Uang di laci saat buka"
                prefix="Rp"
                inputMode="numeric"
                value={cash}
                onChange={(e) => setCash(e.target.value.replace(/[^\d.]/g, ''))}
              />
              <ActionRow>
                <Button
                  htmlType="button"
                  type="outline"
                  color="light"
                  width="auto"
                  disabled={opening}
                  onClick={() => onPay({ ...pay, source: 'outside' })}
                >
                  Bayar di luar laci
                </Button>
                <Button htmlType="button" width="auto" isLoading={opening} onClick={open}>
                  Buka shift
                </Button>
              </ActionRow>
            </div>
          )}
        </div>
      ) : (
        <TextField
          label="Jatuh tempo (boleh kosong)"
          type="date"
          value={dueDate}
          error={dueError}
          onChange={(e) => onDueDate(e.target.value)}
        />
      )}
    </div>
  )
}
