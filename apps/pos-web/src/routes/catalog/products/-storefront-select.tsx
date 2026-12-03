import { Dialog } from '@umkmall/ui'
import { Badge, Button, CheckBox } from '@umkmall/ui/primitives'
import { useRouter } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { rupiah } from '@/components/page'
import { notifySuccess, showError } from '@/lib/feedback'
import { setStorefront, type Product } from '../-api'
import { batchToast, NOT_SHOWN, READY, showPreview, storefrontLabel, toggleId } from './-storefront'

/**
 * V3-13 (design 70) "Pilih beberapa": the page's products with a check box each, the count chosen, "Batal pilih", and
 * "Sembunyikan" / "Tampilkan". Both actions confirm the count first, because a price becomes public.
 */
export function StorefrontSelect({ products, onDone }: { products: Product[]; onDone: () => void }) {
  const router = useRouter()
  const [ids, setIds] = useState<string[]>([])
  const [ask, setAsk] = useState<'show' | 'hide' | null>(null)
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const chosen = products.filter((p) => ids.includes(p.id))
  const preview = showPreview(chosen)
  const n = chosen.length

  const run = async (show: boolean) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    // Every chosen id goes: pos-api changes only what may change and counts the rest for the toast.
    const r = await setStorefront({ data: { productIds: ids, show } }).catch((): { ok: false; error: string; status: number } => ({
      ok: false,
      error: 'Tidak bisa terhubung.',
      status: 0,
    }))
    running.current = false
    setBusy(false)
    if (!r.ok) {
      showError(r, {
        action: show ? 'menampilkan produk di Etalase' : 'menyembunyikan produk dari Etalase',
        title: 'Etalase belum berubah',
        fallback: 'Produk tetap seperti semula.',
        retry: () => void run(show),
      })
      return
    }
    setAsk(null)
    notifySuccess(batchToast(r.result))
    await router.invalidate()
    onDone()
  }

  return (
    <div className="flex flex-col">
      <div className="sticky top-0 z-10 flex flex-col gap-3 border-b border-border-light bg-default-primary p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm font-medium text-default-primary" aria-live="polite">
          {n} terpilih
        </p>
        <ActionRow>
          <Button type="outline" color="light" width="auto" onClick={onDone}>
            Batal pilih
          </Button>
          <Button type="outline" color="primary" width="auto" disabled={n === 0} onClick={() => setAsk('hide')}>
            {`Sembunyikan ${n} produk`}
          </Button>
          <Button width="auto" disabled={n === 0} onClick={() => setAsk('show')}>
            {`Tampilkan ${n} produk`}
          </Button>
        </ActionRow>
      </div>
      <ul className="flex flex-col divide-y divide-border-light">
        {products.map((p) => {
          const label = storefrontLabel(p)
          return (
            <li key={p.id} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2">
              <CheckBox
                label={p.name}
                checked={ids.includes(p.id)}
                onChange={() => setIds((x) => toggleId(x, p.id))}
              />
              <span className="flex shrink-0 items-center gap-2 text-sm tabular-nums text-default-secondary">
                {rupiah(p.sellingPrice)}
                <Badge color={label === READY ? 'success' : 'light'}>{label === READY ? READY : NOT_SHOWN}</Badge>
              </span>
            </li>
          )
        })}
      </ul>
      <Dialog open={ask === 'show'} onOpenChange={(o) => !o && !busy && setAsk(null)} title={preview.title} size="small" centered>
        <div className="flex flex-col gap-4 px-6 pt-2 pb-6">
          <p className="text-sm text-default-primary">{preview.detail}</p>
          {preview.ok > 0 && (
            <p className="text-sm text-default-secondary">Nama, foto, dan harga jual akan terlihat pembeli saat Etalase aktif.</p>
          )}
          <ActionRow>
            <Button type="outline" color="light" width="auto" disabled={busy} onClick={() => setAsk(null)}>
              {preview.ok > 0 ? 'Batal' : 'Tutup'}
            </Button>
            {preview.ok > 0 && (
              <Button width="auto" isLoading={busy} onClick={() => void run(true)}>
                {`Tampilkan ${preview.ok} produk`}
              </Button>
            )}
          </ActionRow>
        </div>
      </Dialog>
      <Dialog open={ask === 'hide'} onOpenChange={(o) => !o && !busy && setAsk(null)} title={`Sembunyikan ${n} produk?`} size="small" centered>
        <div className="flex flex-col gap-4 px-6 pt-2 pb-6">
          <p className="text-sm text-default-secondary">Produk ini tidak akan tampil di Etalase. Penjualan di kasir tidak berubah.</p>
          <ActionRow>
            <Button type="outline" color="light" width="auto" disabled={busy} onClick={() => setAsk(null)}>
              Batal
            </Button>
            <Button width="auto" isLoading={busy} onClick={() => void run(false)}>
              {`Sembunyikan ${n} produk`}
            </Button>
          </ActionRow>
        </div>
      </Dialog>
    </div>
  )
}
