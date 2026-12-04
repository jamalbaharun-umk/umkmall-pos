import { isRedirect, useRouter } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { showError } from '@/lib/feedback'
import { findProductByBarcode, loadTillProductsByIds, loadVariantRows, searchTillProducts, type Product } from './-api'
import {
  ALL_CATEGORIES,
  deviceCategories,
  type SearchFailure,
  failureKind,
  findDeviceBarcode,
  hasMorePages,
  isBrowsingFirstPage,
  mergeKnown,
  searchDevice,
  TILL_PAGE_SIZE,
  TILL_SEARCH_DEBOUNCE_MS,
  type TillCategory,
} from './-catalog'
import { offlineNow } from './-catalog-ui'
import { deviceCatalogStore, memoryCatalogStore, warmDeviceCatalog, type CatalogStore, type DeviceCatalog } from './-catalog-cache'

// Plan 2026-12-04-001: what the till grid shows. The first page comes with the page (and with the offline copy of the
// page); a search, a category or "Muat lagi" asks pos-api; without an answer the device's copy answers.

export type CatalogSource = 'first' | 'server' | 'device'

// A browser without IndexedDB keeps the copy in memory while the page is open.
let fallbackStore: CatalogStore | null = null
const storeOf = (): CatalogStore => deviceCatalogStore() ?? (fallbackStore ??= memoryCatalogStore())

const noAnswer = (e: unknown) => failureKind(e, offlineNow()) === 'no_answer'
const isRefusal = (e: unknown) => failureKind(e, offlineNow()) === 'refused'
/**
 * A thrown failure as the error dialog reads it (pr252-01): no answer is status 0 (the dialog says the server is out of
 * reach, or no signal when the browser is offline); pos-web's own failure is a 500 ("gangguan di sistem kami").
 */
const asFailure = (e: unknown) => (isRefusal(e) ? e : { ok: false as const, status: noAnswer(e) ? 0 : 500 })

export function useTillCatalog({
  first,
  firstTotal,
  categories: firstCategories,
  actorId,
}: {
  first: Product[]
  firstTotal: number
  categories: TillCategory[]
  actorId: string
}) {
  const router = useRouter()
  const [q, setQ] = useState('')
  const [category, setCategory] = useState(ALL_CATEGORIES)
  const [results, setResults] = useState<{ data: Product[]; total: number; page: number; source: CatalogSource }>({
    data: first,
    total: firstTotal,
    page: 1,
    source: 'first',
  })
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [failed, setFailed] = useState<SearchFailure | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [device, setDevice] = useState<DeviceCatalog | null>(null)
  const deviceRef = useRef<DeviceCatalog | null>(null)
  deviceRef.current = device
  const [known, setKnown] = useState<Map<string, Product>>(() => mergeKnown(new Map(), first))
  const knownRef = useRef(known)
  knownRef.current = known
  const remember = useCallback((...lists: Product[][]) => {
    const next = mergeKnown(knownRef.current, ...lists)
    knownRef.current = next
    setKnown(next)
  }, [])
  const follow = useCallback(
    (e: unknown) => {
      if (isRedirect(e)) void router.navigate(e.options as never)
    },
    [router],
  )

  // The device copy: read once, filled again in the background while there is signal (D4).
  useEffect(() => {
    let live = true
    const store = storeOf()
    void store
      .get(actorId)
      .then((c) => live && c && setDevice(c))
      .catch(() => {})
    if (offlineNow() || !actorId) return
    void warmDeviceCatalog(store, actorId, async (page) => {
      const r = await searchTillProducts({ data: { q: '', categoryId: ALL_CATEGORIES, page } })
      if (!r.ok) throw r // a refused page stops the fill and keeps the old copy
      return r.data
    }, {
      live: () => live,
    })
      .then(async (r) => {
        if (r !== 'filled' || !live) return
        const c = await store.get(actorId)
        if (live && c) setDevice(c)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [actorId])

  /** The device's answer for this search, a number of pages of it, or null when the device has no copy. */
  const fromDevice = (term: string, cat: string, page: number) => {
    const c = deviceRef.current
    if (!c) return null
    const all = searchDevice(c.products, term, cat)
    return { data: all.slice(0, page * TILL_PAGE_SIZE), total: all.length, page, source: 'device' as const }
  }

  // A reloaded first page (after a sale: fresh stock) replaces the copies the till knew.
  useEffect(() => remember(first), [first])

  // Which request is the newest: an older answer never replaces a newer one.
  const seq = useRef(0)
  useEffect(() => {
    const n = ++seq.current
    setFailed(null)
    if (isBrowsingFirstPage(q, category)) {
      setLoading(false)
      setResults({ data: first, total: firstTotal, page: 1, source: 'first' })
      return
    }
    if (offlineNow()) {
      setLoading(false)
      const d = fromDevice(q, category, 1)
      if (d) setResults(d)
      else setFailed('offline')
      return
    }
    setLoading(true)
    const timer = setTimeout(() => {
      searchTillProducts({ data: { q, categoryId: category, page: 1 } })
        .then((r) => {
          if (n !== seq.current) return
          // pr252-01: pos-api answered with an error. That is not "no signal": the error state and the dialog say so.
          if (!r.ok) {
            setFailed('server')
            return showError(r, { action: 'mencari produk', retry: () => setAttempt((a) => a + 1) })
          }
          remember(r.data.data)
          setResults({ data: r.data.data, total: r.data.total, page: 1, source: 'server' })
        })
        .catch((e: unknown) => {
          if (n !== seq.current) return
          if (isRedirect(e)) return follow(e)
          const d = noAnswer(e) ? fromDevice(q, category, 1) : null
          if (d) return setResults(d)
          // No answer and no copy: the server is out of reach (the browser has signal) or the browser is offline.
          if (noAnswer(e)) return setFailed(offlineNow() ? 'offline' : 'unreachable')
          // pos-web itself failed (a 500 of its own): a server error, said as one.
          setFailed('server')
          showError({ status: 500 }, { action: 'mencari produk', retry: () => setAttempt((a) => a + 1) })
        })
        .finally(() => n === seq.current && setLoading(false))
    }, TILL_SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [q, category, first, firstTotal, attempt])

  const hasMore = results.source === 'device' ? results.data.length < results.total : hasMorePages(results.page, results.total)

  const loadMore = async () => {
    if (!hasMore || loadingMore) return
    const n = seq.current
    const page = results.page + 1
    if (results.source === 'device' || offlineNow()) {
      const d = fromDevice(q, category, results.source === 'device' ? page : Math.ceil(results.data.length / TILL_PAGE_SIZE) + 1)
      if (d) setResults(d)
      return
    }
    setLoadingMore(true)
    try {
      const answer = await searchTillProducts({ data: { q, categoryId: category, page } })
      if (n !== seq.current) return
      if (!answer.ok) throw answer // pos-api's error: the caller's dialog says so, never the device note
      const r = answer.data
      remember(r.data)
      setResults((prev) => ({
        data: [...new Map([...prev.data, ...r.data].map((p) => [p.id, p])).values()],
        total: r.total,
        page,
        source: 'server',
      }))
    } catch (e) {
      if (isRedirect(e)) return follow(e)
      if (n !== seq.current) return
      if (isRefusal(e)) throw e
      // No answer: the device's copy carries on from what is shown.
      const d = noAnswer(e) ? fromDevice(q, category, Math.ceil(results.data.length / TILL_PAGE_SIZE) + 1) : null
      if (d) setResults(d)
      else throw asFailure(e)
    } finally {
      setLoadingMore(false)
    }
  }

  /**
   * D5: the products with these ids, from what the till knows, then pos-api, then the device's copy. `unloaded` names
   * the ids that are still unknown because the lookup got an error or no answer: the caller keeps those lines. An id
   * pos-api answered without (deleted or switched off) is not in it: that line goes, as before.
   */
  const resolve = async (ids: string[]): Promise<{ products: Product[]; unloaded: string[] }> => {
    const missing = ids.filter((id) => !knownRef.current.has(id))
    let answered = true
    if (missing.length > 0) {
      const found = offlineNow()
        ? null
        : await loadTillProductsByIds({ data: missing }).then(
            (r) => (r.ok ? r.data : null),
            (e: unknown) => {
              follow(e)
              return null
            },
          )
      answered = found !== null
      const kept = (deviceRef.current?.products ?? []).filter((p) => missing.includes(p.id))
      // pos-api's copy wins over the device's.
      remember(kept, found ?? [])
    }
    const products = ids.flatMap((id) => {
      const p = knownRef.current.get(id)
      return p ? [p] : []
    })
    const unloaded = answered ? [] : ids.filter((id) => !knownRef.current.has(id))
    return { products, unloaded }
  }

  /** D6: a variant group's sellable rows: pos-api, else the device's copy, else the rows the grid shows. */
  const variantRows = async (groupId: string, shownRows: Product[]): Promise<Product[]> => {
    const rows = offlineNow()
      ? null
      : await loadVariantRows({ data: groupId }).then(
          (r) => (r.ok ? r.data : null),
          (e: unknown) => {
            follow(e)
            return null
          },
        )
    const fallback = (deviceRef.current?.products ?? []).filter((p) => p.variantGroupId === groupId)
    const best = rows ?? (fallback.length ? fallback : shownRows)
    remember(best)
    return best
  }

  /** D7: a scanned code: pos-api; without an answer, the device's copy (null = unknown there too). */
  const scan = async (code: string): Promise<Product | null> => {
    try {
      const r = await findProductByBarcode({ data: code })
      if (!r.ok) throw r // pos-api's error: the scan's dialog names it, never the device's copy
      if (r.data) remember([r.data])
      return r.data
    } catch (e) {
      if (isRedirect(e) || isRefusal(e)) throw e
      if (!noAnswer(e)) throw asFailure(e)
      const c = deviceRef.current
      if (!c) throw asFailure(e)
      return findDeviceBarcode(c.products, code)
    }
  }

  // Tabs: the page's categories; a page opened without them (an old offline copy) uses the device's.
  const categories = useMemo(
    () => (firstCategories.length > 0 ? firstCategories : device ? deviceCategories(device.products) : []),
    [firstCategories, device],
  )

  return {
    q,
    setQ,
    category,
    setCategory,
    categories,
    shown: results.data,
    total: results.total,
    source: results.source,
    loading,
    failed,
    retry: () => setAttempt((a) => a + 1),
    hasMore,
    loadingMore,
    loadMore,
    known,
    /** What the till knows right now (read after an await, where `known` of the render would be old). */
    knownNow: () => knownRef.current,
    remember,
    resolve,
    variantRows,
    scan,
  }
}
