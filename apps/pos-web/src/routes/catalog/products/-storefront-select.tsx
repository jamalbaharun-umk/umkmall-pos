import { Badge, Button, CheckBox, Dialog } from '@umkmall/ui/primitives'
import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { rupiah } from '@/components/page'
import { notifySuccess, showError } from '@/lib/feedback'
import { setStorefront, type Product } from '../-api'
import { answerLost, batchToast, hidePreview, lostAnswerText, NOT_SHOWN, overBatchText, READY, showPreview, storefrontLabel } from './-storefront'

/**
 * V3-13 (design 70) "Pilih beberapa": the page's products with a check box each, the count chosen, "Batal pilih", and
 * "Sembunyikan" / "Tampilkan". Both actions confirm the count first, because a price becomes public.
 *
 * g70-01: the selection is kept as the chosen products themselves, across pages and searches, so the count, the
 * confirm and the ids sent are always the same set; the bar says how many are outside the list on screen.
 */
export function StorefrontSelect({ products, onDone }: { products: Product[]; onDone: () => void }) {
  const router = useRouter()
  const [chosen, setChosen] = useState<Product[]>([])
  const [ask, setAsk] = useState<'show' | 'hide' | null>(null)
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const head = useRef<HTMLParagraphElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const preview = showPreview(chosen)
  const hide = hidePreview(chosen)
  const n = chosen.length
  const over = overBatchText(n)
  const onScreen = new Set(products.map((p) => p.id))
  const elsewhere = chosen.filter((p) => !onScreen.has(p.id)).length
  const isChosen = (id: string) => chosen.some((p) => p.id === id)
  const toggle = (p: Product) => setChosen((x) => (x.some((c) => c.id === p.id) ? x.filter((c) => c.id !== p.id) : [...x, p]))

  // g70-03: on a phone the list opens below the fold; bring the bar into view and put focus on it. g70b-01: the
  // scroll goes to the wrapper, not to the sticky bar: scrolling to a sticky element overshoots, and the first product
  // ended up under the bar.
  useEffect(() => {
    top.current?.scrollIntoView({ block: 'start' })
    head.current?.focus({ preventScroll: true })
  }, [])

  const run = async (show: boolean) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    // Every chosen id goes: pos-api changes only what may change and counts the rest for the toast.
    const send = () =>
      setStorefront({ data: { productIds: chosen.map((p) => p.id), show } }).catch((): { ok: false; error: string; status: number } => ({
        ok: false,
        error: 'Tidak bisa terhubung.',
        status: 0,
      }))
    let r = await send()
    // V3f-03: a lost answer is checked by sending the same batch once more before anything is said.
    if (answerLost(r)) r = await send()
    running.current = false
    setBusy(false)
    if (!r.ok) {
      const context = {
        action: show ? 'menampilkan produk di Etalase' : 'menyembunyikan produk dari Etalase',
        title: answerLost(r) ? 'Belum pasti tersimpan' : 'Etalase belum berubah',
        fallback: 'Produk tetap seperti semula.',
        retry: () => void run(show),
      }
      if (answerLost(r)) showError(r, context, () => lostAnswerText(show))
      else showError(r, context)
      return
    }
    setAsk(null)
    const told = batchToast(r.result)
    if (told.changed) notifySuccess(told.text)
    else
      showError(told.text, { action: 'mengubah Etalase', title: 'Etalase tidak berubah' }, () => ({
        what: told.text,
        todo: 'Cek produk yang dipilih, lalu pilih yang belum tampil.',
        code: 'STOREFRONT_UNCHANGED',
        primary: 'none',
        closeLabel: 'Tutup',
      }))
    await router.invalidate()
    onDone()
  }

  return (
    <div ref={top} className="flex scroll-mt-20 flex-col">
      {/* g70c: the over-limit warning takes its own line under the count and the buttons, so it never squeezes them. */}
      <div className="sticky top-0 z-10 flex flex-col gap-3 border-b border-border-light bg-default-primary p-4 xl:flex-row xl:flex-wrap xl:items-center xl:justify-between">
        <p ref={head} tabIndex={-1} className="shrink-0 whitespace-nowrap text-sm font-medium text-default-primary outline-none" aria-live="polite">
          {n} terpilih{elsewhere > 0 ? `, ${elsewhere} di luar daftar ini` : ''}
        </p>
        {over && (
          <p role="alert" className="text-sm text-default-error xl:order-last xl:basis-full">
            {over}
          </p>
        )}
        {/* g70-02: the buttons wrap instead of running under the sidebar on a tablet. */}
        <ActionRow className="sm:flex-wrap xl:w-auto">
          <Button type="outline" color="light" width="auto" onClick={onDone}>
            Batal pilih
          </Button>
          <Button type="outline" color="primary" width="auto" disabled={n === 0 || !!over} onClick={() => setAsk('hide')}>
            {`Sembunyikan ${n} produk`}
          </Button>
          <Button width="auto" disabled={n === 0 || !!over} onClick={() => setAsk('show')}>
            {`Tampilkan ${n} produk`}
          </Button>
        </ActionRow>
      </div>
      <ul className="flex flex-col divide-y divide-border-light">
        {products.map((p) => {
          const label = storefrontLabel(p)
          return (
            // g70-04: the whole row toggles; a tap on the box or its name is the check box's own.
            <li
              key={p.id}
              className="flex min-h-14 cursor-pointer items-center justify-between gap-3 px-4 py-2"
              onClick={(e) => {
                if (!(e.target as HTMLElement).closest('label,input')) toggle(p)
              }}
            >
              <div className="min-w-0 flex-1">
                <CheckBox label={p.name} checked={isChosen(p.id)} onChange={() => toggle(p)} />
              </div>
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
      <Dialog open={ask === 'hide'} onOpenChange={(o) => !o && !busy && setAsk(null)} title={hide.title} size="small" centered>
        <div className="flex flex-col gap-4 px-6 pt-2 pb-6">
          {hide.detail && <p className="text-sm text-default-primary">{hide.detail}</p>}
          {hide.ok > 0 && (
            <p className="text-sm text-default-secondary">Produk ini tidak akan tampil di Etalase. Penjualan di kasir tidak berubah.</p>
          )}
          <ActionRow>
            <Button type="outline" color="light" width="auto" disabled={busy} onClick={() => setAsk(null)}>
              {hide.ok > 0 ? 'Batal' : 'Tutup'}
            </Button>
            {hide.ok > 0 && (
              <Button width="auto" isLoading={busy} onClick={() => void run(false)}>
                {`Sembunyikan ${hide.ok} produk`}
              </Button>
            )}
          </ActionRow>
        </div>
      </Dialog>
    </div>
  )
}
