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
  const [query, setQuery] = useState('')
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
    setQuery(q.trim())
    if (!q.trim()) {
      setResults(initial)
      setLoading(false)
      setFailed(false)
      return
    }
    setLoading(true)
    timer.current = setTimeout(async () => {
      try {
        // A failed server call can answer anything ({} on a 500): only a list of rows is stored, else "Gagal memuat" (g67k-01).
        const rows = searchRows<T>(await search(q.trim().slice(0, 60)))
        if (!rows) throw new Error('bad search answer')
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

  const options = useMemo(
    () => pickerOptions({ lead, results, picked: seen.get(value), query }),
    [results, seen, value, lead, query],
  )

  return (
    // g67L-01, g67M2-01: the list never grows past the field at any width (it starts at the field's left, so the
    // library's 100vw cap still ran past the right edge); a long message or name wraps instead.
    <div className="[&_.w-max]:max-w-full [&_.w-max_p]:whitespace-normal [&_.w-max_p]:break-words">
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
    </div>
  )
}

/**
 * The rows the list shows. Before anything is typed: the fixed choices, the value already chosen and the first rows.
 * While a search is typed, a fixed choice or the chosen value is shown only when its name holds the search, so a
 * search that found nothing (or failed offline) shows its message instead of looking like a match (g67j-01).
 */
export function pickerOptions<T extends Item>({ lead, results, picked, query }: { lead: readonly T[]; results: readonly T[]; picked?: T; query: string }) {
  const q = query.trim().toLowerCase()
  const fits = (i: T) => !q || i.name.toLowerCase().includes(q)
  const rows = [...lead.filter(fits), ...results.filter((i) => !lead.some((l) => l.id === i.id))]
  if (picked && fits(picked) && !rows.some((i) => i.id === picked.id)) rows.unshift(picked)
  return rows.map((i) => ({ value: i.id, label: i.name, hint: i.hint }))
}

/** The rows of a search answer, or undefined when it is not a list of `{ id, name }` rows. */
export function searchRows<T extends Item>(answer: unknown): T[] | undefined {
  if (!Array.isArray(answer)) return undefined
  const ok = answer.every((i) => i && typeof i === 'object' && typeof (i as Item).id === 'string' && typeof (i as Item).name === 'string')
  return ok ? (answer as T[]) : undefined
}
