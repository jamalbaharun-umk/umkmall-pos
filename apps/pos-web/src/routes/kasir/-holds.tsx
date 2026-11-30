import { Button, Dialog } from '@umkmall/ui'
import { useEffect, useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { ErrorText } from '@/components/pos-page'
import { showError } from '@/lib/feedback'
import { deleteHold, listHolds, type HeldCart } from './-api'
import { holdContents, holdLabel } from './-holds-helpers'

/**
 * UMK-2155: "Tahan keranjang" and the list of held carts. The page owns the cart: it puts the cart aside
 * (`onHold`) and takes a hold back into the till (`onOpen`); this row only shows and asks.
 */
export function HoldRow({
  hasCart,
  disabled,
  onHold,
  onOpen,
}: {
  hasCart: boolean
  disabled: boolean
  onHold: () => Promise<void>
  onOpen: (id: string) => Promise<boolean>
}) {
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<HeldCart[]>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState<string>()
  const [count, setCount] = useState<number>()
  const [confirming, setConfirming] = useState<string>()
  // A second tap must come soon after the first; otherwise the question is forgotten.
  useEffect(() => {
    if (!confirming) return
    const t = setTimeout(() => setConfirming(undefined), 4000)
    return () => clearTimeout(t)
  }, [confirming])
  const holding = useRef(false)

  const refresh = async () => {
    const res = await listHolds().catch(() => null)
    if (!res || !res.ok) {
      setError(res && !res.ok ? res.error : 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.')
      return
    }
    setError(undefined)
    setRows(res.data.data)
    setCount(res.data.data.length)
  }
  useEffect(() => {
    void refresh()
  }, [])
  useEffect(() => {
    if (open) void refresh()
  }, [open])

  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-default-secondary">
        Ditahan
        {hasCart && <span className="block text-xs">Simpan dulu, layani pelanggan lain.</span>}
      </dt>
      <dd className="flex flex-wrap items-center justify-end gap-x-4 text-right">
        {hasCart && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              // One request at a time: a double tap must not hold the cart twice.
              if (holding.current) return
              holding.current = true
              void onHold()
                .then(refresh)
                .finally(() => {
                  holding.current = false
                })
            }}
            className="min-h-11 text-default-brand hover:underline disabled:opacity-50"
          >
            Tahan keranjang
          </button>
        )}
        <button type="button" onClick={() => setOpen(true)} className="min-h-11 text-default-brand hover:underline">
          Keranjang ditahan{count ? ` (${count})` : ''}
        </button>
      </dd>
      <Dialog open={open} onOpenChange={setOpen} centered title={`Ditahan${rows ? ` (${rows.length})` : ''}`}>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 pb-6">
          <ErrorText>{error}</ErrorText>
          {!rows && !error && <p className="text-sm text-default-secondary">Memuat…</p>}
          {rows && rows.length === 0 && <p className="text-sm text-default-secondary">Tidak ada keranjang yang ditahan.</p>}
          {hasCart && rows && rows.length > 0 && (
            <p className="text-sm text-default-secondary">Tahan atau kosongkan keranjang yang sekarang dulu sebelum membuka keranjang yang ditahan.</p>
          )}
          <ul className="space-y-3">
            {rows?.map((h) => (
              <li key={h.id} className="space-y-2 rounded-2xl border border-default-primary p-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{holdLabel(h.number, h.createdAt)}</p>
                    <p className="break-words">{holdContents(h.firstItem, h.itemCount, h.estimatedTotal)}</p>
                    <p className="text-default-secondary">
                      {h.itemCount} barang · ditahan {h.heldBy}
                    </p>
                    {h.stale && <p className="text-default-secondary">Dari hari sebelumnya. Hapus kalau tidak dipakai.</p>}
                  </div>
                </div>
                <ActionRow>
                  <Button
                    width="auto"
                    type="outline"
                    color="light"
                    disabled={busy === h.id}
                    onClick={async () => {
                      // One tap asks, the second deletes: a held cart cannot be got back.
                      if (confirming !== h.id) return setConfirming(h.id)
                      setConfirming(undefined)
                      setBusy(h.id)
                      const res = await deleteHold({ data: h.id }).catch(() => null)
                      setBusy(undefined)
                      if (res && !res.ok && res.status !== 404)
                        return showError(res, { action: 'menghapus keranjang ditahan', fallback: 'Keranjang ditahan belum bisa dihapus.' })
                      void refresh()
                    }}
                  >
                    {confirming === h.id ? 'Yakin hapus?' : 'Hapus'}
                  </Button>
                  <Button
                    width="auto"
                    disabled={hasCart || busy === h.id}
                    isLoading={busy === h.id}
                    onClick={async () => {
                      setBusy(h.id)
                      const ok = await onOpen(h.id)
                      setBusy(undefined)
                      if (ok) setOpen(false)
                      void refresh() // an opened cart leaves the list, so the count must follow
                    }}
                  >
                    Buka
                  </Button>
                </ActionRow>
              </li>
            ))}
          </ul>
          <p className="text-xs text-default-secondary">
            Total dihitung ulang saat dibuka. Keranjang yang ditahan tidak mengurangi stok sampai dibayar.
          </p>
        </div>
      </Dialog>
    </div>
  )
}

