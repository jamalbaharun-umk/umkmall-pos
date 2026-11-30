import { Link, useRouter } from '@tanstack/react-router'
import { Alert, Button } from '@umkmall/ui'
import { Switch } from '@umkmall/ui/primitives'
import { useRef, useState } from 'react'
import { Panel } from '@/components/page'
import { notifySuccess, showError } from '@/lib/feedback'
import { type MissingStock, setDeductOnSale } from './-api'
import { deductHint } from './-recipe'
import type { Recipe } from './-recipe'

/**
 * UMK-2162, design 66: "Potong bahan saat terjual". Off by default; pos-api turns it on only when every ingredient has
 * stock, and its list of the ones without stock is shown here ("Isi stok bahan dulu") rather than in the error dialog.
 */
export function DeductPanel({ recipe: r }: { recipe: Recipe }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [missing, setMissing] = useState<MissingStock[]>([])
  const lock = useRef(false)
  const empty = r.lines.length === 0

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
      notifySuccess(enabled ? 'Bahan dipotong saat terjual' : 'Potong bahan dimatikan')
      await router.invalidate()
      return
    }
    if ('missing' in res) return setMissing(res.missing)
    setMissing([])
    showError(res, enabled ? 'menyalakan potong bahan' : 'mematikan potong bahan')
  }

  return (
    <Panel className="flex flex-col gap-3 p-4">
      <Switch label="Potong bahan saat terjual" checked={r.deductOnSale} loading={busy} disabled={empty && !r.deductOnSale} onCheckedChange={(on) => void change(on)} />
      <p className="text-sm text-default-secondary">{deductHint(r)}</p>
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
    </Panel>
  )
}
