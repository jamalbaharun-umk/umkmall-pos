import { Link, useRouter } from '@tanstack/react-router'
import { Alert, Button } from '@umkmall/ui'
import { Switch } from '@umkmall/ui/primitives'
import { useRef, useState } from 'react'
import { useHydrated } from '@/lib/use-hydrated'
import { useConfirm } from '@/components/pos-page'
import { ActionRow } from '@/components/action-row'
import { Panel } from '@/components/page'
import { notifySuccess, showError } from '@/lib/feedback'
import { type MissingStock, setDeductOnSale, zeroProductStock } from './-api'
import { deductHint, DEDUCT_MODES, deductModeName, zeroStockConfirm } from './-recipe'
import type { Recipe } from './-recipe'

/**
 * UMK-2162, design 66: "Potong bahan saat terjual". Off by default; pos-api turns it on only when every ingredient has
 * stock, and its list of the ones without stock is shown here ("Isi stok bahan dulu") rather than in the error dialog.
 */
export function DeductPanel({ recipe: r }: { recipe: Recipe }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [missing, setMissing] = useState<MissingStock[]>([])
  const [ownStock, setOwnStock] = useState<number | null>(null)
  const lock = useRef(false)
  const empty = r.lines.length === 0
  // F7-06: before the page is ready a tap on the switch does nothing; it stays disabled until then.
  const ready = useHydrated()
  const { ask, dialog } = useConfirm()

  /** R9 a7-03: count the product's own stock to 0, then switch on, in one confirm. */
  function zeroAndEnable(onHand: number) {
    ask(
      'Nolkan stok produk dan nyalakan?',
      async () => {
        const zeroed = await zeroProductStock({ data: r.product.id })
        if (!zeroed.ok) return zeroed
        setOwnStock(null)
        await change(true)
      },
      { body: zeroStockConfirm(r.product.name, onHand), label: 'Nolkan dan nyalakan', color: 'primary', action: 'menolkan stok produk' },
    )
  }

  async function change(enabled: boolean) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    const res = await setDeductOnSale({ data: { id: r.id, enabled } }).catch(() => ({
      ok: false as const,
      status: 0,
      error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.',
    }))
    lock.current = false
    setBusy(false)
    if (res.ok) {
      setMissing([])
      setOwnStock(null)
      notifySuccess(enabled ? 'Stok bahan kini berkurang setiap terjual' : 'Stok bahan tidak lagi berkurang saat terjual')
      await router.invalidate()
      return
    }
    if ('missing' in res) return setMissing(res.missing)
    setMissing([])
    if ('onHand' in res) return setOwnStock(res.onHand)
    setOwnStock(null)
    showError(res, enabled ? 'menyalakan pengurangan stok bahan' : 'mematikan pengurangan stok bahan')
  }

  return (
    <Panel className="flex flex-col gap-3 p-4">
      {/* R9 a7-04: the two ways a recipe product is stocked, named, so "Produksi" being closed in one is no surprise. */}
      <p className="text-sm font-semibold text-default-primary">Cara stok produk ini: {deductModeName(r.deductOnSale)}</p>
      <Switch label="Kurangi stok bahan setiap terjual" checked={r.deductOnSale} loading={busy} disabled={!ready || (empty && !r.deductOnSale)} onCheckedChange={(on) => void change(on)} />
      <p className="text-sm text-default-secondary">{deductHint(r)}</p>
      <ul className="list-disc pl-5 text-sm text-default-secondary">
        {DEDUCT_MODES.map((m) => (
          <li key={m.name}>
            <span className="font-medium text-default-primary">{m.name}:</span> {m.text}
          </li>
        ))}
      </ul>
      {ownStock !== null && (
        <Alert variant="warning" size="small" role="alert">
          <div className="flex flex-col gap-2">
            <p className="font-semibold">Produk ini masih punya stok sendiri ({ownStock.toLocaleString('id-ID')})</p>
            <p>Habiskan stoknya dulu, atau nolkan stoknya sekarang lalu nyalakan.</p>
            <ActionRow align="start">
              <Button width="auto" size="small" type="outline" color="light" asChild>
                <Link to="/stok-opname">Ke Hitung stok</Link>
              </Button>
              <Button width="auto" size="small" type="outline" color="primary" disabled={busy} onClick={() => zeroAndEnable(ownStock)}>
                Nolkan stok produk dan nyalakan
              </Button>
            </ActionRow>
          </div>
        </Alert>
      )}
      {missing.length > 0 && (
        <Alert variant="warning" size="small" role="alert">
          <div className="flex flex-col gap-2">
            <p className="font-semibold">Isi stok bahan dulu</p>
            <p>Bahan ini belum pernah punya stok:</p>
            <ul className="list-disc pl-5">
              {missing.map((m) => (
                <li key={m.id}>{m.name}</li>
              ))}
            </ul>
            <div>
              <Button width="auto" size="small" type="outline" color="primary" asChild>
                <Link to="/pembelian">Ke Pembelian</Link>
              </Button>
            </div>
          </div>
        </Alert>
      )}
      {dialog}
    </Panel>
  )
}
