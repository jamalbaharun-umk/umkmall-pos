import { createFileRoute, notFound, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ListPager } from '@/components/list-pager'
import { pageOf, perPageOf, type PageSearch } from '@/lib/paging'
import { Card } from '@umkmall/ui/compositions'
import { Alert, Badge, Button, Chip, Icon, Menu, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TextField, Select } from '@umkmall/ui/primitives'
import { notifySuccess, showError } from '@/lib/feedback'
import { loadReport, loadUnsold, rupiah, type FieldErrors, type Report } from './-api'
import { unsoldDaysOf, unsoldTitle, unsoldDetail, unsoldEmpty, unsoldFooter, unsoldValue, type Unsold, type UnsoldDays } from '@/lib/unsold'
import { cardLayout, cashDiff, checkRange, QUICK_RANGES, quickRange, REPORTS, soloReport, type CashierSummary, type Column, type ReportDef } from './-reports'
import { useSolo } from '@/components/shell'
import { ReportError, ReportLayout, ReportPending } from './-ui'
import { offlineSafe } from './-offline'
import { ActionRow } from '@/components/action-row'
import { ReportVisuals } from '@/components/report-visual'
import { downloadPdf } from './-pdf-download'
import { rangeLabel } from './-pdf'
import { KIND_BY_JENIS } from './-visuals'

type Search = { from?: string; to?: string; cashier?: string; category?: string; shiftCashier?: string; unsold?: UnsoldDays } & PageSearch

export const Route = createFileRoute('/laporan/$jenis')({
  validateSearch: (s): Search => ({
    ...(typeof s.from === 'string' ? { from: s.from } : {}),
    ...(typeof s.to === 'string' ? { to: s.to } : {}),
    ...(typeof s.cashier === 'string' && s.cashier ? { cashier: s.cashier } : {}),
    ...(typeof s.category === 'string' && s.category ? { category: s.category } : {}),
    ...(typeof s.shiftCashier === 'string' && s.shiftCashier ? { shiftCashier: s.shiftCashier } : {}),
    // "Kesehatan usaha" links to stock unsold for 180 days (design 72).
    ...(unsoldDaysOf(s.unsold) !== 30 ? { unsold: unsoldDaysOf(s.unsold) } : {}),
    page: pageOf(s.page),
    perPage: perPageOf(s.perPage),
  }),
  loaderDeps: ({ search }) => search,
  // Design 71 rule 5: pos-api answers one page of rows; totals and the cashier panel come from every row.
  loader: async ({ params, deps }) => {
    if (!Object.hasOwn(REPORTS, params.jenis)) throw notFound()
    return offlineSafe(loadReport({ data: { kind: REPORTS[params.jenis].kind, ...deps, page: deps.page ?? 1 } }))
  },
  component: ReportPage,
  pendingComponent: ReportPending,
  errorComponent: ({ error }) => <ReportError error={error} />,
})

const cell = (c: Column, v: string | number | null | undefined) =>
  v == null ? (c.cashDiff ? 'Belum dihitung' : 'Tidak ada') : c.cashDiff ? cashDiff(Number(v)) : c.money ? rupiah(Number(v)) : String(v)

// V3f-01: on A4 (portrait or landscape) every column and the totals fit the page: the table's scroll box no longer
// clips, text columns wrap, money stays on one line, and the type and padding shrink to fit.
const PRINT_CSS = `@media print {
  @page { margin: 10mm; }
  body * { visibility: hidden; }
  #laporan-cetak, #laporan-cetak * { visibility: visible; }
  #laporan-cetak { position: absolute; inset: 0 auto auto 0; width: 100%; border: 0; box-shadow: none; padding: 0; }
  #laporan-cetak div { overflow: visible !important; }
  #laporan-cetak table { width: 100% !important; min-width: 0 !important; table-layout: auto; font-size: 7.5pt; }
  #laporan-cetak th, #laporan-cetak td { white-space: normal !important; padding: 2px 3px !important; height: auto !important; }
  #laporan-cetak td.tabular-nums, #laporan-cetak th.text-right { white-space: nowrap !important; }
  #laporan-cetak tr { break-inside: avoid; }
  #laporan-cetak dl { break-inside: avoid; font-size: 9pt; }
}`

const dateLabel = (d: string) =>
  new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`))

function ReportPage() {
  const result = Route.useLoaderData()
  const search = Route.useSearch()
  const jenis = Route.useParams().jenis
  const solo = useSolo()
  const def = soloReport(REPORTS[jenis], solo, result.ok ? (result.data.cashierNames ?? result.data.rows).map((n) => (typeof n === 'string' ? { cashier: n } : n)) : [])
  // A refused range keeps the form, with pos-api's message on the field it names.
  if (!result.ok && result.status !== 422) return <ReportError message={result.error} />
  return (
    <ReportLayout title={def.title}>
      {result.ok ? (
        <>
          <RangeForm
            key={`${result.data.from}_${result.data.to}_${search.cashier ?? ''}_${search.category ?? ''}`}
            jenis={jenis}
            from={result.data.from}
            to={result.data.to}
            timezone={result.data.timezone}
            cashiers={result.data.cashiers}
            cashier={search.cashier}
            categories={result.data.categories}
            category={result.data.category?.id}
          />
          <TopTotals def={def} report={result.data} />
          {/* The charts are for the whole store; beside a one-cashier table they would not add up. */}
          {!search.cashier && !result.data.category && <ReportVisuals kind={KIND_BY_JENIS[jenis]} query={{ from: result.data.from, to: result.data.to }} />}
          <Printable def={def} report={result.data} />
          {def.kind === 'products' && <UnsoldSection category={result.data.category ?? null} days={search.unsold ?? 30} />}
        </>
      ) : (
        <RangeForm jenis={jenis} from={search.from ?? ''} to={search.to ?? ''} serverErrors={result.errors ?? { _: result.error }} />
      )}
    </ReportLayout>
  )
}

/** Design 59: the answer first. The two figures an owner asks for sit above the chart and the table. */
function TopTotals({ def, report }: { def: ReportDef; report: Report }) {
  const keys = def.kind === 'sales' ? (['revenue', 'grossProfit'] as const) : []
  const tiles = keys.map((k) => def.totals.find((t) => t.key === k)).filter((t) => !!t)
  if (tiles.length === 0) return null
  return (
    <section aria-label="Ringkasan" className="mb-4 grid grid-cols-2 gap-3 print:hidden">
      {tiles.map((t) => (
        <Card key={t.key} variant="outlined" padding="medium">
          <p className="text-sm text-default-secondary">{t.label}</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-default-primary">{rupiah(report.totals[t.key] ?? 0)}</p>
        </Card>
      ))}
      {tiles.some((t) => t.key === 'grossProfit') && (
        <p className="col-span-2 text-xs text-default-secondary">
          Untung dari jualan = penjualan dikurangi modal barang, sebelum biaya toko. Tidak termasuk pajak.
        </p>
      )}
    </section>
  )
}

/** Downloads the CSV through the session route; says how it went in a toast. */
async function downloadCsv(jenis: string, from: string, to: string, keep: Keep) {
  const res = await fetch(`/laporan/csv/${jenis}?${new URLSearchParams({ from, to, ...keep })}`).catch(() => null)
  if (!res?.ok) {
    // Only our route's JSON `{ message }` is shown; anything else (a proxy page, a framework error) gets the generic line.
    const body = res?.headers.get('content-type')?.includes('application/json')
      ? ((await res.json().catch(() => null)) as { message?: unknown } | null)
      : null
    const fromServer = res && [403, 422, 502].includes(res.status) && typeof body?.message === 'string' ? body.message : null
    showError(
      res ? { status: res.status, error: fromServer ?? undefined } : { status: 0 },
      { action: 'mengunduh laporan', fallback: 'Laporan belum bisa diunduh.' },
    )
    return
  }
  const url = URL.createObjectURL(await res.blob())
  const a = Object.assign(document.createElement('a'), { href: url, download: `laporan-${jenis}-${from}_${to}.csv` })
  a.click()
  URL.revokeObjectURL(url)
  notifySuccess('Laporan CSV diunduh')
}

/** The filters a new range keeps: the cashier (sales report) and the category (product report). */
type Keep = { cashier?: string; category?: string }

function RangeForm({
  jenis,
  from: from0,
  to: to0,
  timezone,
  serverErrors,
  cashiers = [],
  cashier,
  categories = [],
  category,
}: {
  jenis: string
  from: string
  to: string
  timezone?: string
  serverErrors?: FieldErrors
  cashiers?: { id: string; name: string }[]
  cashier?: string
  categories?: { id: string; name: string }[]
  category?: string
}) {
  const navigate = useNavigate()
  const keep: Keep = { ...(cashier ? { cashier } : {}), ...(category ? { category } : {}) }
  const [from, setFrom] = useState(from0)
  const [to, setTo] = useState(to0)
  const [errors, setErrors] = useState<FieldErrors>(serverErrors ?? {})
  // L8-03: the date fields open only for "Pilih tanggal", a range no chip gives, or a refused range; otherwise the
  // totals sit right under the chips instead of 1.3 screens down.
  const chipRange = QUICK_RANGES.some((q) => {
    const r = quickRange(q.key)
    return r.from === from0 && r.to === to0
  })
  const [custom, setCustom] = useState(!!serverErrors || !chipRange)
  const [exporting, setExporting] = useState(false)
  // The busy state only applies on the next render; two clicks in one tick must still start one export.
  const exportRunning = useRef(false)
  // Each action checks the dates first, with the same messages pos-api would answer.
  const valid = () => {
    const e = checkRange(from, to)
    setErrors(e)
    return Object.keys(e).length === 0
  }
  // CSV and PDF share one lock: the dates are checked first, and a second pick while one runs starts nothing.
  const exportWith = async (run: () => Promise<unknown>) => {
    if (exportRunning.current || !valid()) return
    exportRunning.current = true
    setExporting(true)
    await run().finally(() => {
      exportRunning.current = false
      setExporting(false)
    })
  }
  const activeQuick = QUICK_RANGES.find((q) => {
    const r = quickRange(q.key, Date.now(), timezone)
    return r.from === from0 && r.to === to0
  })?.key
  return (
    <Card variant="outlined" padding="medium" className="mb-4 print:hidden">
      {/* Design 59: the usual ranges one tap away; "Pilih tanggal" is the two date fields below. */}
      <div role="group" aria-label="Rentang cepat" className="mb-3 flex flex-wrap gap-2">
        {/* R4-04: on the 1st, "Hari ini" and "Bulan ini" are the same days; only the first chip that fits shows active. */}
        {QUICK_RANGES.map((q) => {
          const r = quickRange(q.key, Date.now(), timezone)
          return (
            <Chip
              key={q.key}
              className="min-h-11"
              state={activeQuick === q.key ? 'active' : 'default'}
              onClick={() => void navigate({ to: '/laporan/$jenis', params: { jenis }, search: { ...r, ...keep } })}
            >
              {q.label}
            </Chip>
          )
        })}
        <Chip
          className="min-h-11"
          state={custom ? 'active' : 'default'}
          aria-expanded={custom}
          aria-controls="laporan-tanggal"
          onClick={() => {
            if (custom && chipRange && !serverErrors) return setCustom(false)
            setCustom(true)
            setTimeout(() => document.getElementById('laporan-dari')?.focus(), 0)
          }}
        >
          Pilih tanggal
        </Chip>
      </div>
      {jenis === 'penjualan' && (cashiers.length > 1 || cashier) && (
        // R9 a8-04: one dropdown, not a chip per cashier, so a store with many staff keeps its totals on the first screen.
        <div className="mb-3 max-w-xs">
          <Select
            label="Kasir"
            size="small"
            showSearch={cashiers.length > 8}
            searchPlaceholder="Cari kasir"
            emptyMessage="Kasir tidak ditemukan"
            options={[{ value: '', label: 'Semua kasir' }, ...cashiers.map((c) => ({ value: c.id, label: c.name }))]}
            value={cashier ?? ''}
            onValueChange={(v) =>
              void navigate({ to: '/laporan/$jenis', params: { jenis }, search: { from: from0, to: to0, ...(v ? { cashier: v } : {}) } })
            }
          />
        </div>
      )}
      {jenis === 'produk' && categories.length > 0 && (
        // R10 a8-15: one product group's sales; the store's totals stay as they are (see the note under the table).
        <div className="mb-3 max-w-xs">
          <Select
            label="Kategori"
            size="small"
            showSearch={categories.length > 8}
            searchPlaceholder="Cari kategori"
            emptyMessage="Kategori tidak ditemukan"
            options={[{ value: '', label: 'Semua kategori' }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
            value={category ?? ''}
            onValueChange={(v) =>
              void navigate({ to: '/laporan/$jenis', params: { jenis }, search: { from: from0, to: to0, ...(v ? { category: v } : {}) } })
            }
          />
        </div>
      )}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          if (valid()) void navigate({ to: '/laporan/$jenis', params: { jenis }, search: { from, to, ...keep } })
        }}
      >
        {custom ? (
          <div id="laporan-tanggal" className="grid gap-3 sm:grid-cols-2">
            <TextField id="laporan-dari" label="Dari tanggal" type="date" value={from} required error={errors.from} onChange={(e) => setFrom(e.target.value)} />
            <TextField label="Sampai tanggal" type="date" value={to} required error={errors.to} onChange={(e) => setTo(e.target.value)} />
          </div>
        ) : (
          <p id="laporan-tanggal" className="text-sm text-default-secondary">{rangeLabel(from, to)}</p>
        )}
        {errors._ && <Alert variant="danger" className="mt-3">{errors._}</Alert>}
        {/* Design 59 follow-up: one "Unduh" button holds CSV, PDF and Cetak, so a phone reaches the data after two buttons, not four. */}
        <ActionRow align="start" className="mt-4">
          <Menu
            label="Unduh laporan"
            side="bottom"
            align="start"
            trigger={
              <Button htmlType="button" type="outline" color="primary" width="auto" isLoading={exporting}>
                Unduh <Icon name="chevron-down" size="sm" />
              </Button>
            }
            items={[
              { id: 'csv', label: 'Unduh CSV (Excel)', onSelect: () => void exportWith(() => downloadCsv(jenis, from, to, keep)) },
              {
                id: 'pdf',
                // g69-18: the product PDF follows the category; a cashier's table goes out as CSV, and the label says why.
                // g69d-02: short enough to stay on one line in the menu.
                label: cashier ? 'Unduh PDF (semua kasir)' : 'Unduh PDF',
                disabled: !!serverErrors || !!cashier,
                onSelect: () =>
                  void exportWith(() => downloadPdf({ jenis, query: { from, to, category }, label: rangeLabel(from, to) })),
              },
              { id: 'cetak', label: 'Cetak', disabled: !!serverErrors, onSelect: () => void window.dispatchEvent(new Event(PRINT_ALL)) },
            ]}
          />
          {custom && <Button htmlType="submit" type="primary" color="primary" width="auto">Tampilkan</Button>}
        </ActionRow>
      </form>
    </Card>
  )
}

/** Cetak asks the report card to fetch every row, print them and go back to the page on screen. */
const PRINT_ALL = 'laporan:cetak-semua'

function Printable({ def, report }: { def: ReportDef; report: Report }) {
  // Design 58: "Laporan kasir" leads with each cashier's drawer difference; a tap shows only that cashier's shifts.
  const search = Route.useSearch()
  const navigate = useNavigate({ from: '/laporan/$jenis' })
  const cashier = search.shiftCashier ?? null
  const perCashier = def.kind === 'shifts' && def.columns.some((c) => c.key === 'cashier')
  const rowCount = report.rowCount ?? report.rows.length
  const pager = (
    <ListPager
      page={report.page ?? 1}
      perPage={report.perPage ?? rowCount}
      total={rowCount}
      shown={report.rows.length}
      noun="baris"
      onPage={(n) => void navigate({ search: (s) => ({ ...s, page: n > 1 ? n : undefined }), resetScroll: false })}
      onPerPage={(n) => void navigate({ search: (s) => ({ ...s, perPage: n, page: undefined }), resetScroll: false })}
    />
  )
  // Cetak prints every row of the range (PR 256 note): it reads the whole report once, prints, and drops it.
  const [printRows, setPrintRows] = useState<Report['rows'] | null>(null)
  useEffect(() => {
    const printAll = async () => {
      const whole = await loadReport({
        data: { kind: def.kind, from: report.from, to: report.to, cashier: search.cashier, category: search.category },
      }).catch(() => null)
      if (!whole?.ok) {
        showError(whole ?? { status: 0 }, { action: 'menyiapkan cetakan', fallback: 'Laporan belum bisa dicetak.' })
        return
      }
      const all = perCashier && cashier ? whole.data.rows.filter((r) => cashierKey(r) === cashier) : whole.data.rows
      flushSync(() => setPrintRows(all))
      window.print()
    }
    const listener = () => void printAll()
    const after = () => setPrintRows(null)
    window.addEventListener(PRINT_ALL, listener)
    window.addEventListener('afterprint', after)
    return () => {
      window.removeEventListener(PRINT_ALL, listener)
      window.removeEventListener('afterprint', after)
    }
  }, [def.kind, report.from, report.to, search.cashier, search.category, perCashier, cashier])
  const rows = printRows ?? report.rows
  const pick = (key: string | null) =>
    void navigate({ search: (s) => ({ ...s, shiftCashier: key ?? undefined, page: undefined }), resetScroll: false })
  return (
    <Card id="laporan-cetak" variant="outlined" padding="medium">
      {/* Cetak prints only this card, not the app shell around it (Lakasir swapped body.innerHTML instead). */}
      <style>{PRINT_CSS}</style>
      <header className="mb-4">
        <h2 className="text-lg font-semibold text-default-primary">{def.title}</h2>
        <p className="text-sm text-default-secondary">
          {dateLabel(report.from)} – {dateLabel(report.to)} · zona waktu {report.timezone}
        </p>
        {report.category && <p className="text-sm font-medium text-default-primary [overflow-wrap:anywhere]">Kategori: {report.category.name}</p>}
        <p className="text-sm text-default-secondary print:hidden">{def.hint}</p>
      </header>
      {report.truncated && (
        <Alert variant="warning" className="mb-4">
          Hanya 5.000 baris pertama yang ditampilkan; total di bawah tetap mencakup seluruh rentang. Unduh CSV atau persempit tanggal.
        </Alert>
      )}
      {perCashier && (report.cashierSummary?.length ?? 0) > 0 && (
        <CashierPanel people={report.cashierSummary ?? []} picked={cashier} onPick={pick} truncated={!!report.truncated} />
      )}
      {rowCount === 0 ? (
        <div className="py-10 text-center">
          <p className="font-medium text-default-primary [overflow-wrap:anywhere]">
            {report.category ? `Belum ada penjualan ${report.category.name} pada rentang ini` : 'Belum ada data pada rentang ini'}
          </p>
          <p className="text-sm text-default-secondary">Pilih tanggal lain lalu tekan Tampilkan.</p>
        </div>
      ) : (
        <>
        <ReportCards def={def} rows={rows} />
        <div className="hidden md:block print:block">
        <Table density="comfortable">
          <TableHeader>
            <TableRow>
              {def.columns.map((c) => (
                <TableHead key={c.key} className={c.money || c.num ? 'whitespace-nowrap text-right' : 'whitespace-nowrap'}>{c.label}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => (
              <TableRow key={i}>
                {def.columns.map((c) => (
                  <TableCell key={c.key} className={c.money || c.num ? 'whitespace-nowrap text-right tabular-nums' : 'whitespace-nowrap'}>{cell(c, r[c.key])}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </div>
        <div className="print:hidden">{pager}</div>
        {rowCount > report.rows.length && (
          <p className="mt-2 text-sm text-default-secondary print:hidden">
            Total dan grafik dihitung dari semua {rowCount.toLocaleString('id-ID')} baris.
          </p>
        )}
        </>
      )}
      {report.category && report.rowTotals ? (
        <CategoryTotals name={report.category.name} totals={report.rowTotals} />
      ) : (
      <dl className="mt-6 grid grid-cols-1 gap-x-8 gap-y-1 border-t border-default-secondary pt-4 sm:grid-cols-2">
        {def.totals.map((t) => (
          <div key={t.key} className="flex justify-between gap-4">
            <dt className="text-default-secondary">{t.label}</dt>
            <dd className="font-medium tabular-nums text-default-primary">{t.money ? rupiah(report.totals[t.key] ?? 0) : (report.totals[t.key] ?? 0)}</dd>
          </div>
        ))}
      </dl>
      )}
      {def.kind === 'sales' && report.totals.creditSales !== undefined && <SalesSplit totals={report.totals} />}
    </Card>
  )
}

/**
 * R10 a8-15: one category's total is the sum of its rows. The order discount, the voucher, tax and rounding belong to a
 * receipt, not to a category, so they are not shown here.
 */
function CategoryTotals({ name, totals }: { name: string; totals: NonNullable<Report['rowTotals']> }) {
  const lines: [string, string][] = [
    ['Jumlah barang', String(totals.qty)],
    ['Total penjualan', rupiah(totals.sales)],
    ['Harga beli barang', rupiah(totals.cost)],
    ['Untung dari jualan', rupiah(totals.grossProfit)],
  ]
  return (
    <section aria-label={`Total ${name}`} className="mt-6 border-t border-default-secondary pt-4">
      {/* R10 g69-13: four lines in one column, so a long amount never crosses the card at 800 px. */}
      <dl className="grid max-w-md gap-y-1">
        {lines.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="min-w-0 text-default-secondary">{label}</dt>
            <dd className="shrink-0 whitespace-nowrap font-medium tabular-nums text-default-primary">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-sm text-default-secondary">
        Diskon pesanan, voucher, pajak dan pembulatan dihitung per struk, jadi tidak dibagi per kategori. Pilih Semua kategori
        untuk melihatnya.
      </p>
    </section>
  )
}

/**
 * R10 r10-a8-02: stock that sold nothing in the last 30 days, most money held first. It does not follow the date range
 * above (always the last 30 days), only the category.
 */
function UnsoldSection({ category, days }: { category: { id: string; name: string } | null; days: UnsoldDays }) {
  type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: Unsold }
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const id = category?.id
  useEffect(() => {
    let live = true
    setState({ status: 'loading' })
    loadUnsold({ data: { category: id, days } })
      .then((r) => live && setState(r.ok ? { status: 'ready', data: r.data } : { status: 'error', message: r.error }))
      .catch(() => live && setState({ status: 'error', message: 'Gagal memuat barang yang tidak laku, coba lagi.' }))
    return () => {
      live = false
    }
  }, [id, days, attempt])
  // The dashboard card links here (#tidak-laku); the section fills in after the page, so scroll once it has its content.
  const scrolled = useRef(false)
  useEffect(() => {
    if (state.status === 'loading' || scrolled.current || window.location.hash !== '#tidak-laku') return
    scrolled.current = true
    const el = document.getElementById('tidak-laku')
    if (!el?.parentElement) return
    const go = () => el.scrollIntoView({ block: 'start' })
    go()
    // The charts above fill in after this and push the section down: follow it for a few seconds, until the owner
    // scrolls or touches the page themselves.
    const resize = new ResizeObserver(go)
    resize.observe(el.parentElement)
    const stop = () => {
      resize.disconnect()
      for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.removeEventListener(e, stop)
    }
    for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.addEventListener(e, stop, { once: true })
    const timer = window.setTimeout(stop, 4000)
    return () => {
      window.clearTimeout(timer)
      stop()
    }
  }, [state.status])
  return (
    <Card id="tidak-laku" variant="outlined" padding="medium" className="mt-4 scroll-mt-20 print:hidden">
      <header className="mb-3">
        <h2 className="text-lg font-semibold text-default-primary">{unsoldTitle(days)}</h2>
        <p className="text-sm text-default-secondary">
          Barang yang masih ada stoknya tetapi tidak terjual {days} hari terakhir{category ? ` di kategori ${category.name}` : ''}.
          Nilainya dihitung dengan harga beli. Barang yang baru ditambahkan bulan ini belum dihitung.
        </p>
      </header>
      {state.status === 'loading' ? (
        <p role="status" className="py-6 text-center text-sm text-default-secondary">Memuat barang yang tidak laku…</p>
      ) : state.status === 'error' ? (
        <div role="alert" className="py-4">
          <Alert variant="danger">{state.message}</Alert>
          <ActionRow align="start" className="mt-3">
            <Button htmlType="button" type="outline" color="primary" width="auto" onClick={() => setAttempt((n) => n + 1)}>
              Coba lagi
            </Button>
          </ActionRow>
        </div>
      ) : state.data.rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-default-secondary [overflow-wrap:anywhere]">
          {unsoldEmpty(state.data.stocked, category?.name, days)}
        </p>
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-default-secondary">
            {state.data.rows.map((r) => (
              <li key={r.productId} className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                <div className="min-w-0 flex-[1_1_12rem]">
                  <p className="font-medium text-default-primary [overflow-wrap:anywhere]">{r.name}</p>
                  <p className="text-sm text-default-secondary">
                    {r.category} · {unsoldDetail(r)}
                  </p>
                </div>
                <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-default-primary">{unsoldValue(r.value)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-default-secondary">{unsoldFooter(state.data.total, state.data.rows.length, state.data.value)}</p>
          {state.data.truncated && (
            <p className="text-sm text-default-secondary">Hanya 5.000 barang pertama yang ditampilkan. Pilih satu kategori untuk mempersempit.</p>
          )}
        </>
      )}
    </Card>
  )
}

/**
 * UMK-1964: the revenue split into Lunas and Kasbon (they add up to it), and the kasbon instalments received in the
 * range on their own line: money in, not new revenue.
 */
function SalesSplit({ totals }: { totals: Record<string, number> }) {
  const line = (label: string, value: number, sub = false) => (
    <div className={`flex justify-between gap-4 ${sub ? 'pl-4' : ''}`}>
      <dt className={sub ? 'text-default-secondary' : 'font-medium text-default-primary'}>{label}</dt>
      <dd className="font-medium tabular-nums text-default-primary">{rupiah(value)}</dd>
    </div>
  )
  return (
    <section aria-label="Lunas dan kasbon" className="mt-4 border-t border-default-secondary pt-4">
      <dl className="grid max-w-md gap-y-1">
        {line('Uang masuk dari jualan', totals.revenue ?? 0)}
        {line('Lunas', totals.settledSales ?? 0, true)}
        {line('Kasbon', totals.creditSales ?? 0, true)}
        {line('Kasbon dibayar (uang masuk)', totals.receivablePaid ?? 0)}
      </dl>
      <p className="mt-2 text-sm text-default-secondary">Pembayaran kasbon bukan penjualan baru; omzet tidak dihitung dua kali.</p>
    </section>
  )
}

const cashierKey = (r: Record<string, string | number | null>) =>
  typeof r.cashierId === 'string' && r.cashierId ? r.cashierId : `name:${String(r.cashier ?? 'Staf')}`

/** A drawer difference with its word, never colour alone: "Pas", "Kurang Rp500", "Lebih Rp500". */
function DiffBadge({ value }: { value: number }) {
  return (
    <Badge color={value === 0 ? 'success' : value < 0 ? 'danger' : 'warning'}>
      {cashDiff(value)}
    </Badge>
  )
}

/** A shortage and a surplus side by side, so +Rp500 on one shift and −Rp500 on another never read as "Pas". */
function DiffBadges({ short, over, uncounted = 0 }: { short: number; over: number; uncounted?: number }) {
  // "Pas" is said only when every shift is counted (L8-04); an open shift has no difference yet.
  if (short === 0 && over === 0)
    return uncounted > 0 ? (
      <Badge color="light">
        Belum dihitung
      </Badge>
    ) : (
      <DiffBadge value={0} />
    )
  return (
    <span className="flex flex-wrap justify-end gap-1">
      {short !== 0 && <DiffBadge value={short} />}
      {over !== 0 && <DiffBadge value={over} />}
    </span>
  )
}

/** Design 58 "Ringkasan per kasir": the range's shortage and surplus, then one line per cashier, largest shortage first. */
function CashierPanel({
  people,
  picked,
  onPick,
  truncated,
}: {
  people: CashierSummary[]
  picked: string | null
  onPick: (id: string | null) => void
  truncated: boolean
}) {
  const short = people.reduce((n, p) => n + p.short, 0)
  const over = people.reduce((n, p) => n + p.over, 0)
  const uncounted = people.reduce((n, p) => n + p.shifts - p.counted, 0)
  return (
    <section aria-label="Ringkasan per kasir" className="mb-4 rounded-xl border border-default-secondary p-4 print:hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold text-default-primary">Selisih kas pada rentang ini</h3>
        <DiffBadges short={short} over={over} uncounted={uncounted} />
      </div>
      <ul className="mt-3 divide-y divide-default-secondary">
        {people.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              aria-pressed={picked === p.id}
              onClick={() => onPick(picked === p.id ? null : p.id)}
              className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left hover:bg-default-secondary ${picked === p.id ? 'bg-default-secondary' : ''}`}
            >
              <span className="min-w-0">
                {/* R10 a8-05: a long cashier name wraps instead of being cut at 360 px. */}
                <span className="block font-medium text-default-primary [overflow-wrap:anywhere]">{p.name}</span>
                <span className="text-sm text-default-secondary">
                  {p.shifts} sesi kasir{p.counted < p.shifts ? `, ${p.shifts - p.counted} belum dihitung` : ''}
                </span>
              </span>
              <DiffBadges short={p.short} over={p.over} uncounted={p.shifts - p.counted} />
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-default-secondary">
        {picked
          ? 'Menampilkan sesi kasir ini saja; total di bawah tetap untuk semua kasir. Ketuk namanya lagi untuk melihat semua.'
          : 'Ketuk nama untuk melihat sesi kasirnya.'}
        {truncated ? ' Ringkasan hanya dari baris yang ditampilkan.' : ''}
      </p>
    </section>
  )
}

/**
 * Design 58 on a phone: each row is a card. The title, the two or three values a decision needs and (for shifts) the
 * difference in words stay in view; every other column opens under Rincian (`cardLayout`).
 */
function ReportCards({ def, rows }: { def: ReportDef; rows: Report['rows'] }) {
  const l = cardLayout(def)
  return (
    <ul aria-label={def.title} className="flex flex-col gap-3 md:hidden print:hidden">
      {rows.map((r, i) => {
        const sub = l.subtitle
          .filter((c) => r[c.key] != null && r[c.key] !== '')
          .map((c) => (c.key === 'number' ? `No. ${r[c.key]}` : cell(c, r[c.key])))
        return (
          <li key={i} className="rounded-xl border border-default-secondary p-3">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0">
                {l.title && <span className="block font-semibold break-words text-default-primary">{cell(l.title, r[l.title.key])}</span>}
                {sub.length > 0 && <span className="text-sm text-default-secondary">{sub.join(' · ')}</span>}
              </span>
              {l.badge &&
                (typeof r[l.badge.key] === 'number' ? (
                  <DiffBadge value={r[l.badge.key] as number} />
                ) : (
                  <Badge color="light">
                    Belum dihitung
                  </Badge>
                ))}
            </div>
            {/* One fact per line, label left: a long label ("Untung setelah biaya toko") stays on one line at 360 px. */}
            <dl className="mt-2 grid gap-1 text-sm">
              {l.facts.map((c) => (
                <div key={c.key} className="flex items-baseline justify-between gap-3">
                  <dt className="whitespace-nowrap text-default-secondary">{c.label}</dt>
                  <dd className="min-w-0 text-right font-semibold tabular-nums break-words text-default-primary">{cell(c, r[c.key])}</dd>
                </div>
              ))}
            </dl>
            {l.more.length > 0 && (
              <details className="mt-2 text-sm">
                <summary className="min-h-11 cursor-pointer py-2 font-medium text-default-brand">Rincian</summary>
                <dl className="grid gap-1">
                  {l.more.map((c) => (
                    <div key={c.key} className="flex justify-between gap-3">
                      <dt className="text-default-secondary">{c.label}</dt>
                      <dd className="text-right tabular-nums text-default-primary">{cell(c, r[c.key])}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </li>
        )
      })}
    </ul>
  )
}
