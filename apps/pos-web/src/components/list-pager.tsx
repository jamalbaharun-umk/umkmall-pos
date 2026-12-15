import { useEffect, useRef, useState } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { Button, Pagination, Select } from '@lapak/ui'
import { footerOf, PER_PAGE, PER_PAGE_OPTIONS, PHONE_PER_PAGE, rangeText, slicePage } from '@/lib/paging'

/**
 * The one list footer of the POS (owner rule 2026-12-04, design 71): every table and list pages. "Menampilkan 21
 * sampai 40 dari 134 pembelian", the rows-per-page choice and the page buttons.
 *
 * In a card 48rem wide or more: one row, the count and the choice on the left, @umkmall/ui `Pagination` (numbered) on
 * the right.
 * On a phone: "Halaman 3 dari 7", then Sebelumnya and Berikutnya side by side (no row of numbers), then the count, then
 * "Per halaman".
 * Ten rows or fewer: no footer. One page: the count alone. A page past the end moves to the last page. While the next
 * page loads every control is inert and the rows on screen stay.
 */
export function ListPager({
  page,
  perPage,
  total,
  shown,
  noun,
  onPage,
  onPerPage,
  perPageOptions = PER_PAGE_OPTIONS,
  footerFrom,
}: {
  page: number
  perPage: number
  total: number
  /** Rows on this page. */
  shown: number
  /** What the rows are: "pembelian", "produk", "baris". */
  noun: string
  onPage: (page: number) => void
  /** Omit to offer no rows-per-page choice. */
  onPerPage?: (perPage: number) => void
  perPageOptions?: readonly number[]
  /** Rows from which a footer shows (default 11); a list paged by fewer rows than that passes its smallest choice + 1. */
  footerFrom?: number
}) {
  const loading = useRouterState({ select: (s) => s.status === 'pending' })
  const f = footerOf(page, perPage, total, shown, footerFrom)
  const go = useRef(onPage)
  go.current = onPage
  useEffect(() => {
    if (f.moveTo) go.current(f.moveTo)
  }, [f.moveTo])
  if (f.kind === 'none') return null
  if (f.moveTo)
    return (
      <div className="border-t border-default-primary p-4 text-center text-sm text-default-secondary sm:text-left" role="status">
        Halaman {page} tidak ada. Memindahkan ke halaman {f.moveTo}.
      </div>
    )
  const summary = <span className="text-sm text-default-secondary">{rangeText(page, perPage, total, shown, noun)}</span>
  if (f.kind === 'count')
    return <div className="flex justify-center border-t border-default-primary p-4 sm:justify-start">{summary}</div>
  const sizes = [...new Set([...perPageOptions, perPage])].sort((a, b) => a - b)
  const choice = (label: string) =>
    onPerPage && (
      <label className="flex items-center gap-2 text-sm text-default-secondary">
        <span className="whitespace-nowrap">{label}</span>
        <span className="w-24">
          <Select
            aria-label="Baris per halaman"
            size="small"
            disabled={loading}
            value={String(perPage)}
            options={sizes.map((n) => ({ value: String(n), label: String(n) }))}
            onValueChange={(v) => onPerPage(Number(v))}
          />
        </span>
      </label>
    )
  return (
    <div className="@container border-t border-default-primary p-4">
      {/* Narrow card (a phone, or a tablet beside the sidebar, g67h-01): no row of numbers. The numbered row needs a
          card of 48rem, measured on the card itself, not the screen. */}
      <div className="flex flex-col items-center gap-3 @3xl:hidden">
        <span className="whitespace-nowrap text-sm font-semibold text-default-primary" aria-current="page">
          Halaman {page} dari {f.pages}
        </span>
        {/* Two equal columns: both labels fit on a 360 px phone (g67g-01). */}
        <div className="grid w-full grid-cols-2 gap-2">
          <Button htmlType="button" type="outline" color="light" size="small" className="min-w-0" disabled={loading || page <= 1} onClick={() => onPage(page - 1)}>
            Sebelumnya
          </Button>
          <Button htmlType="button" type="outline" color="light" size="small" className="min-w-0" disabled={loading || page >= f.pages} onClick={() => onPage(page + 1)}>
            Berikutnya
          </Button>
        </div>
        {summary}
        {choice('Per halaman')}
      </div>
      <div className="hidden flex-wrap items-center justify-between gap-3 @3xl:flex">
        <div className="flex flex-wrap items-center gap-3">
          {summary}
          {choice('Baris per halaman')}
        </div>
        <Pagination page={page} pageCount={f.pages} onPageChange={onPage} disabled={loading} size="small" />
      </div>
    </div>
  )
}

/**
 * Paging in the screen for a short list the server answers whole (design 71, section E): roles, devices, collectors.
 * `resetKey` is the search or filter: when it changes the list goes back to page 1. Pass `url` to keep the page in
 * the address (design 71 rule 9) instead of in the screen's state.
 */
export function useLocalPager<T>(
  rows: readonly T[],
  noun: string,
  resetKey = '',
  url?: { page?: number; perPage?: number; onPage: (page: number) => void; onPerPage: (perPage: number) => void },
) {
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(PER_PAGE)
  // A phone starts at 10 rows like the server-paged lists (design 71, g67g-02); the server render has no screen size.
  useEffect(() => {
    if (window.matchMedia('(max-width: 639px)').matches) setPerPage(PHONE_PER_PAGE)
  }, [])
  const [key, setKey] = useState(resetKey)
  if (key !== resetKey) {
    setKey(resetKey)
    setPage(1)
  }
  const at = url ? (url.page ?? 1) : page
  const size = url?.perPage ?? perPage
  const shown = slicePage(rows, at, size)
  const pager = (
    <ListPager
      page={at}
      perPage={size}
      total={rows.length}
      shown={shown.length}
      noun={noun}
      onPage={url ? url.onPage : setPage}
      onPerPage={(n) => {
        if (url) return url.onPerPage(n)
        setPerPage(n)
        setPage(1)
      }}
    />
  )
  return { shown, pager }
}
