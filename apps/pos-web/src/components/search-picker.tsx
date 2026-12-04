import { Select } from '@umkmall/ui'
import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { latestOnly, PICKER_DEBOUNCE_MS } from '../lib/product-search'

type Item = { id: string; name: string; hint?: string }
const NONE: never[] = []

/**
 * A form picker that never holds a whole list (design 71 rule 6): the first 20 before anything is typed, then pos-api's
 * search as you type, 20 at a time. `known` names the value already chosen when it is not in the first 20.
 */
export function SearchPicker<T extends Item>({
  label,
  ariaLabel,
  value,
  initial,
  lead = NONE,
  known = NONE,
  search,
  noun,
  error,
  placeholder,
  onPick,
}: {
  label?: ComponentProps<typeof Select>['label']
  /** For a picker without a visible label, such as a filter. */
  ariaLabel?: string
  value: string
  /** Fixed choices above the rows ("Semua kategori"), always offered and never searched. */
  lead?: T[]
  initial: T[]
  known?: T[]
  search: (q: string) => Promise<T[]>
  /** What the rows are, lower case: "pemasok", "resep". */
  noun: string
  error?: string
  placeholder?: string
  onPick: (item: T) => void
}) {
  const [results, setResults] = useState<T[]>(initial)
  const [seen, setSeen] = useState<ReadonlyMap<string, T>>(() => new Map([...lead, ...known, ...initial].map((i) => [i.id, i])))
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const order = useRef(latestOnly())
  useEffect(() => () => clearTimeout(timer.current), [])
  // A row added from the form (Tambah pemasok baru) is offered and named at once.
  useEffect(() => {
    setResults(initial)
    setSeen((s) => new Map([...s, ...[...known, ...initial].map((i) => [i.id, i] as const)]))
  }, [initial, known])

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
    timer.current = setTimeout(async () => {
      try {
        const rows = await search(q.trim().slice(0, 60))
        if (!order.current.isLatest(n)) return
        setResults(rows)
        setSeen((s) => new Map([...s, ...rows.map((i) => [i.id, i] as const)]))
        setFailed(false)
      } catch {
        if (!order.current.isLatest(n)) return
        setResults([])
        setFailed(true)
      } finally {
        if (order.current.isLatest(n)) setLoading(false)
      }
    }, PICKER_DEBOUNCE_MS)
  }

  const options = useMemo(() => {
    const list = [...lead, ...results.filter((i) => !lead.some((l) => l.id === i.id))].map((i) => ({
      value: i.id,
      label: i.name,
      hint: i.hint,
    }))
    const picked = seen.get(value)
    return picked && !list.some((o) => o.value === value) ? [{ value: picked.id, label: picked.name, hint: picked.hint }, ...list] : list
  }, [results, seen, value, lead])

  return (
    <Select
      {...(ariaLabel ? { 'aria-label': ariaLabel } : { label: label ?? '' })}
      size="small"
      showSearch
      placeholder={placeholder ?? `Pilih ${noun}`}
      searchPlaceholder={`Cari ${noun}`}
      emptyMessage={failed ? `Gagal memuat ${noun}. Periksa koneksi.` : `${noun[0].toUpperCase()}${noun.slice(1)} tidak ditemukan`}
      loading={loading}
      loadingMessage={`Mencari ${noun}…`}
      error={error}
      options={options}
      value={value || (lead.some((l) => l.id === value) ? value : undefined)}
      onSearch={onSearch}
      onValueChange={(v) => {
        const item = seen.get(v)
        if (item) onPick(item)
      }}
    />
  )
}
