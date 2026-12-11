import { Alert, Button, Dialog, SegmentedControl, SelectionCard, TextField } from '@lapak/ui'
import { useEffect, useState, type RefObject } from 'react'
import { ActionRow } from '@/components/action-row'
import { rupiah } from '@/components/pos-page'
import {
  MAX_OJOL_REF,
  MAX_TABLE_LABEL,
  OJOL_APPS,
  ORDER_TYPE_LABEL,
  type OjolApp,
  type OrderChoice,
  type OrderType,
} from './-order-type'

/**
 * UMK-2385 design 76, screen 1: the order type above the menu. Shown only when more than one type is on. Choosing
 * Ojol asks for the app first ("Pesanan dari mana?"); the order keeps its type until the app is picked.
 */
export const OJOL_NEEDS_SIGNAL =
  'Pesanan ojol perlu sinyal untuk disimpan. Pesanan tetap di keranjang; simpan lagi saat sinyal kembali.'

export function OrderTypeSegment({
  types,
  order,
  onChange,
}: {
  types: OrderType[]
  order: OrderChoice
  onChange: (o: OrderChoice) => void
}) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <SegmentedControl
        aria-label="Jenis pesanan"
        className="grid w-full grid-cols-3 rounded-ds-xl [&>*]:min-h-11"
        options={types.map((t) => ({ value: t, label: ORDER_TYPE_LABEL[t] }))}
        value={order.type ?? ''}
        onChange={(v) => {
          const type = v as OrderType
          if (type === 'ojol') return setAsking(true)
          onChange({ ...order, type, app: null, ojolRef: '' })
        }}
      />
      <OjolAppSheet
        open={asking}
        current={order.app}
        onClose={() => setAsking(false)}
        onPick={(app) => {
          setAsking(false)
          onChange({ ...order, type: 'ojol', app })
        }}
      />
    </>
  )
}

/** Screen 2: which ojol app the order came from. */
export function OjolAppSheet({
  open,
  current,
  onClose,
  onPick,
}: {
  open: boolean
  current: OjolApp | null
  onClose: () => void
  onPick: (app: OjolApp) => void
}) {
  const [pick, setPick] = useState<OjolApp>(current ?? 'gofood')
  useEffect(() => {
    if (open) setPick(current ?? 'gofood')
  }, [open, current])
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} centered size="small" title="Pesanan dari mana?">
      <div className="flex flex-col gap-4 px-6 pb-6">
        <SelectionCard
          aria-label="Aplikasi ojol"
          options={OJOL_APPS.map((a) => ({ value: a.key, label: a.label }))}
          value={[pick]}
          onValueChange={(v) => setPick((v.slice(-1)[0] as OjolApp | undefined) ?? pick)}
        />
        <ActionRow>
          <Button width="auto" type="outline" color="light" onClick={onClose}>
            Batal
          </Button>
          <Button width="auto" onClick={() => onPick(pick)}>
            Pilih
          </Button>
        </ActionRow>
      </div>
    </Dialog>
  )
}

/** Screen 3: the order's type, and the table number or name (an ojol order may also keep the app's code). */
export function OrderDetails({
  order,
  label,
  onChange,
  onChangeApp,
}: {
  order: OrderChoice
  label: string
  onChange: (o: OrderChoice) => void
  onChangeApp: () => void
}) {
  return (
    <div className="space-y-2 rounded-2xl border border-default-primary p-3">
      <p className="flex items-center justify-between gap-2 text-sm">
        <span className="text-default-secondary">Jenis</span>
        <span className="flex items-center gap-1 font-semibold">
          {label}
          {order.type === 'ojol' && (
            <Button type="text" size="compact" width="auto" className="min-h-11" onClick={onChangeApp}>
              Ganti
            </Button>
          )}
        </span>
      </p>
      <TextField
        label="Nomor meja atau nama (boleh kosong)"
        size="small"
        maxLength={MAX_TABLE_LABEL}
        value={order.tableLabel}
        onChange={(e) => onChange({ ...order, tableLabel: e.target.value })}
      />
      {order.type === 'ojol' && (
        <TextField
          label="Kode pesanan atau nama driver (boleh kosong)"
          size="small"
          maxLength={MAX_OJOL_REF}
          value={order.ojolRef}
          onChange={(e) => onChange({ ...order, ojolRef: e.target.value })}
        />
      )}
    </div>
  )
}

/** Screen 3b: an ojol order is paid through the app. No cash, no QRIS, nothing goes into the drawer. */
export function OjolPay({
  app,
  total,
  busy,
  error,
  errorRef,
  notice,
  onClose,
  onSave,
}: {
  app: string
  total: number
  busy: boolean
  error?: string
  errorRef: RefObject<HTMLDivElement | null>
  notice: string | null
  onClose: () => void
  onSave: () => void
}) {
  return (
    <div className="flex max-h-[88dvh] flex-col gap-4 overflow-y-auto p-4 sm:p-6">
      <h2 className="text-lg font-semibold">Bayar ojol</h2>
      <dl className="space-y-2 rounded-2xl border border-default-primary p-3 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-default-secondary">Jenis</dt>
          <dd className="font-semibold">Ojol, {app}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-default-secondary">Total</dt>
          <dd className="font-semibold text-default-brand">{rupiah(total)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-default-secondary">Cara bayar</dt>
          <dd className="font-semibold">Dibayar lewat {app}</dd>
        </div>
      </dl>
      <Alert variant="info" size="small">
        Uang masuk dari {app}, bukan dari laci kas. Tercatat di baris sendiri pada tutup kasir dan laporan.
      </Alert>
      {notice && (
        <Alert variant="warning" size="small" role="status">
          {notice}
        </Alert>
      )}
      {error && (
        <div ref={errorRef}>
          <Alert variant="danger" size="small" role="alert">
            {error}
          </Alert>
        </div>
      )}
      <ActionRow>
        <Button width="auto" type="outline" color="light" onClick={onClose} disabled={busy}>
          Batal
        </Button>
        <Button width="auto" isLoading={busy} onClick={onSave}>
          Simpan pesanan
        </Button>
      </ActionRow>
    </div>
  )
}
