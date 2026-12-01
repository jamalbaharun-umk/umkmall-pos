import { useRouter } from '@tanstack/react-router'
import { Alert, Button, Chip, Dialog, TextField } from '@umkmall/ui/primitives'
import { useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { notifySuccess, showError } from '@/lib/feedback'
import { writeOffStock, type WriteOffReason } from '../../-api'
import { WRITE_OFF_REASONS, writeOffErrors } from './-write-off'

/**
 * a6-07 "Kurangi stok": damaged, expired, lost or used goods leave the stock without a full stock count. Their
 * cost shows in Untung rugi as Susut stok.
 */
export function WriteOffDialog({
  open,
  onClose,
  productId,
  productName,
  unit,
  onHand,
}: {
  open: boolean
  onClose: () => void
  productId: string
  productName: string
  unit: string
  onHand: number
}) {
  const router = useRouter()
  const [qty, setQty] = useState('')
  const [reason, setReason] = useState<WriteOffReason | ''>('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  // One key per dialog: a double tap or a retry after a lost answer takes the units once.
  const key = useRef(crypto.randomUUID())

  function close() {
    if (busy) return
    setQty('')
    setReason('')
    setNote('')
    setErrors({})
    key.current = crypto.randomUUID()
    onClose()
  }

  async function save() {
    if (inFlight.current) return
    const local = writeOffErrors({ qty, reason }, onHand)
    setErrors(local)
    if (Object.keys(local).length || !reason) return
    inFlight.current = true
    setBusy(true)
    try {
      const r = await writeOffStock({
        data: { productId, key: key.current, qty: Number(qty), reason, ...(note.trim() ? { note: note.trim() } : {}) },
      })
      if (r.error) {
        setErrors(r.errors ?? { form: r.error })
        showError(r, 'mengurangi stok')
        return
      }
      notifySuccess(`Stok ${productName} dikurangi ${qty} ${unit}`)
      setBusy(false)
      inFlight.current = false
      close()
      await router.invalidate()
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  const label = WRITE_OFF_REASONS.find((r) => r.value === reason)?.label.toLowerCase()
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()} title="Kurangi stok" size="small" centered closeDisabled={busy}>
      <div className="flex flex-col gap-4 px-6 pt-2 pb-6">
        <p className="text-sm text-default-secondary">
          Untuk barang rusak, kedaluwarsa, hilang atau dipakai sendiri. Stok sekarang {onHand} {unit}. Harga belinya masuk Barang hilang dan rusak di
          Untung rugi.
        </p>
        <TextField
          label={`Berapa ${unit}?`}
          inputMode="numeric"
          value={qty}
          autoFocus
          error={errors.qty}
          onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ''))}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm text-default-secondary">Alasannya</legend>
          <div className="flex flex-wrap gap-2">
            {WRITE_OFF_REASONS.map((r) => (
              <Chip key={r.value} state={reason === r.value ? 'active' : 'default'} onClick={() => setReason(r.value)}>
                {r.label}
              </Chip>
            ))}
          </div>
          {errors.reason && (
            <p role="alert" className="text-sm text-default-error">
              {errors.reason}
            </p>
          )}
        </fieldset>
        <TextField label="Catatan (boleh kosong)" value={note} maxLength={200} error={errors.note} onChange={(e) => setNote(e.target.value)} />
        {errors.form && (
          <Alert variant="danger" size="small" role="alert">
            {errors.form}
          </Alert>
        )}
        <ActionRow>
          <Button type="outline" color="light" width="auto" disabled={busy} onClick={close}>
            Batal
          </Button>
          <Button type="primary" color="danger" width="auto" isLoading={busy} onClick={() => void save()}>
            {qty && Number(qty) > 0 ? `Kurangi ${qty} ${unit}${label ? `, ${label}` : ''}` : 'Kurangi stok'}
          </Button>
        </ActionRow>
      </div>
    </Dialog>
  )
}
