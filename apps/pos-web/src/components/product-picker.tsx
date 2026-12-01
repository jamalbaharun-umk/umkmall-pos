import { Select } from '@umkmall/ui'
import { Button } from '@umkmall/ui/primitives'
import { useEffect, useMemo, useRef, useState } from 'react'
import { searchStockProducts } from '../routes/pembelian/-api'
import { latestOnly, PICKER_DEBOUNCE_MS, pickerOptions, remember, type PickerProduct, type PickerUse } from '../lib/product-search'

/**
 * A product picker for a line of a purchase or a stock opname. Searches pos-api as you type (name, SKU or
 * barcode, 20 rows a time) instead of holding the whole catalogue, so a store of 500+ products stays light.
 * `initial` is the first page (shown before anything is typed); `known` holds products of lines that are
 * already saved, so their names show before any search.
 */
export function ProductPicker({
  label,
  value,
  initial,
  known,
  error,
  use = 'stock',
  onPick,
}: {
  label: string
  value: string
  initial: PickerProduct[]
  known?: PickerProduct[]
  error?: string
  /** `purchase` also lists products made without stock (R9 a6-01). */
  use?: PickerUse
  onPick: (product: PickerProduct) => void
}) {
  const [results, setResults] = useState<PickerProduct[]>(initial)
  const [seen, setSeen] = useState<ReadonlyMap<string, PickerProduct>>(() =>
    remember(new Map(), [...(known ?? []), ...initial]),
  )
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  // L6-05: the search that failed, kept after the list closes so "Coba lagi" below the field can run it again.
  const [failedQuery, setFailedQuery] = useState<string | null>(null)
  const [retrying, setRetrying] = useState(false)
  const [reloaded, setReloaded] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const order = useRef(latestOnly())

  useEffect(() => () => clearTimeout(timer.current), [])

  function onSearch(q: string) {
    clearTimeout(timer.current)
    const n = order.current.next()
    if (!q.trim()) {
      setResults(initial)
      setLoading(false)
      setFailed(false)
      return
    }
    setLoading(true)
    setReloaded(false)
    timer.current = setTimeout(async () => {
      try {
        const page = await searchStockProducts({ data: { q, use } })
        if (!order.current.isLatest(n)) return
        setResults(page.data)
        setSeen((s) => remember(s, page.data))
        setFailed(false)
        setFailedQuery(null)
      } catch {
        if (!order.current.isLatest(n)) return
        setResults([])
        setFailed(true)
        setFailedQuery(q)
      } finally {
        if (order.current.isLatest(n)) setLoading(false)
      }
    }, PICKER_DEBOUNCE_MS)
  }

  async function retry() {
    if (failedQuery === null || retrying) return
    clearTimeout(timer.current)
    const n = order.current.next()
    setRetrying(true)
    try {
      const page = await searchStockProducts({ data: { q: failedQuery, use } })
      if (!order.current.isLatest(n)) return
      setResults(page.data)
      setSeen((s) => remember(s, page.data))
      setFailed(false)
      setFailedQuery(null)
      setReloaded(true)
    } catch {
      // Still offline: the line below the field stays, with its button.
    } finally {
      setRetrying(false)
    }
  }

  const options = useMemo(() => pickerOptions(results, seen.get(value)), [results, seen, value])

  return (
    <div className="flex flex-col gap-1">
      <Select
        aria-label={label}
        size="small"
        showSearch
        placeholder="Pilih produk"
        searchPlaceholder="Cari nama, SKU, atau barcode"
        emptyMessage={failed ? 'Gagal memuat produk. Periksa koneksi.' : 'Produk tidak ditemukan'}
        loading={loading}
        loadingMessage="Mencari produk…"
        error={error}
        options={options}
        value={value || undefined}
        onSearch={onSearch}
        onValueChange={(v) => {
          const picked = seen.get(v)
          if (picked) {
            setReloaded(false)
            onPick(picked)
          }
        }}
      />
      {failedQuery !== null && (
        <div role="alert" className="flex flex-wrap items-center gap-x-2 text-sm text-default-danger">
          Gagal memuat produk &ldquo;{failedQuery}&rdquo;.
          <Button type="text" color="primary" width="auto" isLoading={retrying} onClick={() => void retry()}>
            Coba lagi
          </Button>
        </div>
      )}
      {reloaded && <p className="text-sm text-default-secondary">Produk sudah dimuat. Buka daftar untuk memilih.</p>}
    </div>
  )
}
