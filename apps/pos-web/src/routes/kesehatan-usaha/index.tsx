import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Card } from '@umkmall/ui/compositions'
import {
  Alert,
  Badge,
  Button,
  LineChart,
  SegmentedBar,
  SegmentedControl,
  StatTile,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@umkmall/ui/primitives'
import { useRef, useState, type ReactNode } from 'react'
import { useIsOwner } from '@/components/shell'
import { Empty, Panel } from '@/components/page'
import { ListPager } from '@/components/list-pager'
import { notifySuccess, showError } from '@/lib/feedback'
import { pageOf, perPageOf, type PageSearch } from '@/lib/paging'
import { rupiah } from '@/lib/rupiah'
import { SCROLL_ROW } from '@/lib/scroll-row'
import {
  BANDS,
  headline,
  historyLength,
  historyText,
  metricText,
  monthLabel,
  PERIODS,
  periodOf,
  periodText,
  productMargin,
  productProfit,
  shareOf,
  STATUS_TONE,
  worstMetric,
  type Health,
  type HealthMetric,
  type HealthPeriod,
  type HealthProducts,
} from '@/lib/business-health'
import { formatDay } from '@/lib/expiry'
import { ReportLayout } from '../laporan/-ui'
import { HealthError, HealthPending } from './-states'
import { offlineSafe } from '../laporan/-offline'
import { loadHealthPage } from './-api'
import { MetricAction } from './-metric-action'

type Search = { period?: HealthPeriod } & PageSearch

// Design 72 "Kesehatan usaha": seven measures against a written standard, the monthly figures behind them, profit per
// product, stock, kasbon, the position from the POS records and how complete the records are. pos-api computes it all.
export const Route = createFileRoute('/kesehatan-usaha/')({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(periodOf(s.period) !== '6' ? { period: periodOf(s.period) } : {}),
    page: pageOf(s.page),
    perPage: perPageOf(s.perPage),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) =>
    offlineSafe(loadHealthPage({ data: { period: deps.period ?? '6', page: deps.page, perPage: deps.perPage } })),
  component: HealthPage,
  pendingComponent: HealthPending,
  pendingMs: 300,
  errorComponent: ({ error }) => <HealthError error={error} />,
})

const TITLE = 'Kesehatan usaha'

function HealthPage() {
  const result = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const owner = useIsOwner()
  if (!result.ok) return <HealthError message={result.error} />
  const { health: h, products } = result.data
  const period = search.period ?? '6'
  const setPeriod = (p: HealthPeriod) => void navigate({ to: '/kesehatan-usaha', search: p === '6' ? {} : { period: p } })
  const noSales = h.history.firstSaleDay === null

  return (
    <ReportLayout title={TITLE} actions={noSales ? undefined : <Downloads period={period} />}>
      <SegmentedControl aria-label="Periode" className={SCROLL_ROW} options={PERIODS} value={period} onChange={setPeriod} />
      {noSales ? (
        <Panel>
          <Empty kind="receipt"
            title="Belum ada penjualan di periode ini"
            action={
              <Button asChild width="auto">
                <Link to="/kasir">Ke Kasir</Link>
              </Button>
            }
          >
            Catat penjualan di Kasir, lalu rapor muncul di sini.
          </Empty>
        </Panel>
      ) : (
        <>
          <Overview h={h} period={period} />
          <section aria-labelledby="ukuran" className="flex flex-col gap-3">
            <h2 id="ukuran" className="text-lg font-semibold text-default-primary">
              Seberapa sehat usaha Anda
            </h2>
            <div className="@container">
              <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 [&>*]:min-w-0">
                {h.metrics.map((m) => (
                  <MetricCard key={m.key} m={m} h={h} period={period} />
                ))}
              </div>
            </div>
          </section>
          <Charts h={h} />
          <Products products={products} search={search} />
          <div className="@container">
            <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 [&>*]:min-w-0">
              <StockCard h={h} />
              <KasbonCard h={h} />
              <PositionCard h={h} />
              <RecordsCard h={h} />
            </div>
          </div>
          {!owner && (
            <p className="text-sm text-default-secondary">PDF rapor untuk bank hanya bisa diunduh oleh pemilik.</p>
          )}
        </>
      )}
    </ReportLayout>
  )
}

function StatusBadge({ m }: { m: Pick<HealthMetric, 'status' | 'statusLabel'> }) {
  return <Badge color={STATUS_TONE[m.status]}>{m.statusLabel}</Badge>
}

function Overview({ h, period }: { h: Health; period: HealthPeriod }) {
  const worst = worstMetric(h)
  return (
    <Card variant="outlined" padding="medium" className="@container flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-default-primary">{TITLE}</p>
          <p className="text-sm text-default-secondary">{periodText(period, h.to)}</p>
        </div>
        <StatusBadge m={{ status: h.overall, statusLabel: h.overallLabel }} />
      </div>
      {h.history.enough ? (
        <>
          <p className="font-semibold text-default-primary">{headline(h)}</p>
          {worst && <MetricAction k={worst.key} />}
        </>
      ) : (
        <Alert variant="info" size="small">
          <strong>Butuh 3 bulan data.</strong> {historyText(h.history)}
        </Alert>
      )}
      <p className="text-sm text-default-secondary">Status ini untuk Anda, bukan penilaian bank atau skor kredit.</p>
      <div className="grid gap-3 @lg:grid-cols-2 @4xl:grid-cols-4">
        <StatTile label="Hasil jualan" value={rupiah(h.totals.revenue)} />
        <StatTile label="Untung dari jualan" value={rupiah(h.totals.grossProfit)} />
        <StatTile label="Untung setelah biaya toko" value={rupiah(h.totals.netProfit)} />
        <StatTile label="Untung per Rp100 jualan" value={productMargin(h.totals.marginBps)} />
      </div>
    </Card>
  )
}

function MetricCard({ m, h, period }: { m: HealthMetric; h: Health; period: HealthPeriod }) {
  const t = metricText(m)
  const b = BANDS[m.key]
  if (m.status === 'not_applicable')
    return (
      <Card variant="outlined" padding="medium" className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <p className="font-semibold text-default-primary">{m.label}</p>
          <StatusBadge m={m} />
        </div>
        <p className="text-sm text-default-secondary">{t.detail}</p>
      </Card>
    )
  return (
    <Card variant="outlined" padding="medium" className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold text-default-primary">{m.label}</p>
        <StatusBadge m={m} />
      </div>
      <p className="text-base font-semibold text-default-primary">{t.value}</p>
      <p className="text-sm text-default-primary">{t.detail}</p>
      <div className="text-sm text-default-secondary">
        <p>Sehat: {b.healthy}</p>
        <p>Perlu perhatian: {b.attention}</p>
        <p>Perlu diperbaiki: {b.fix}</p>
        <p className="mt-1">{b.source}</p>
      </div>
      <MetricAction k={m.key} />
    </Card>
  )
}

function Charts({ h }: { h: Health }) {
  const rows = h.monthly ?? []
  const categories = rows.map((r) => monthLabel(r.month))
  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 [&>*]:min-w-0">
        <Card variant="outlined" padding="medium">
          <LineChart
            title="Hasil jualan per bulan"
            description="Tanpa pajak. Grafik mulai dari nol."
            categories={categories}
            series={[{ label: 'Hasil jualan', values: rows.map((r) => r.revenue) }]}
            unit="rupiah"
            categoryLabel="Bulan"
            markLast
            area
          />
        </Card>
        <Card variant="outlined" padding="medium">
          <LineChart
            title="Untung setelah biaya toko per bulan"
            description="Hasil jualan dikurangi harga modal, susut stok dan biaya toko."
            categories={categories}
            series={[{ label: 'Untung setelah biaya toko', values: rows.map((r) => r.netProfit), color: 2 }]}
            unit="rupiah"
            categoryLabel="Bulan"
            markLast
          />
        </Card>
      </div>
    </div>
  )
}

function Products({ products, search }: { products: HealthProducts | null; search: Search }) {
  const navigate = useNavigate()
  const go = (next: PageSearch) => void navigate({ to: '/kesehatan-usaha', search: { ...search, ...next } })
  return (
    <Card variant="outlined" padding="medium" className="flex flex-col gap-3">
      <header>
        <h2 className="text-lg font-semibold text-default-primary">Untung tiap produk</h2>
        <p className="text-sm text-default-secondary">Diurutkan dari untung terbesar.</p>
      </header>
      {!products ? (
        <Alert variant="danger" size="small">
          Daftar produk belum bisa dimuat. Muat ulang halaman sebentar lagi.
        </Alert>
      ) : products.rowCount === 0 ? (
        <p className="py-4 text-center text-sm text-default-secondary">Belum ada produk terjual di periode ini.</p>
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-default-secondary md:hidden">
            {products.rows.map((p) => (
              <li key={p.productId} className="flex flex-col gap-1 py-3">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium text-default-primary [overflow-wrap:anywhere]">{p.name}</span>
                  <ProductNote p={p} />
                </div>
                <Line label="Hasil jualan" value={rupiah(p.sales)} />
                <Line label="Untung" value={productProfit(p)} strong />
                <p className="text-sm text-default-secondary">{productMargin(p.marginBps)} per Rp100</p>
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
            <Table density="comfortable">
              <TableHeader>
                <TableRow>
                  <TableHead>Produk</TableHead>
                  <TableHead className="text-right">Hasil jualan</TableHead>
                  <TableHead className="text-right">Untung</TableHead>
                  <TableHead className="text-right">Untung per Rp100</TableHead>
                  <TableHead>Catatan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.rows.map((p) => (
                  <TableRow key={p.productId}>
                    <TableCell>{p.name}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">{rupiah(p.sales)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">{productProfit(p)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">{productMargin(p.marginBps)}</TableCell>
                    <TableCell>
                      <ProductNote p={p} empty="Tanpa catatan" />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ListPager
            page={products.page}
            perPage={products.perPage}
            total={products.rowCount}
            shown={products.rows.length}
            noun="produk"
            onPage={(page) => go({ page })}
            onPerPage={(perPage) => go({ page: 1, perPage })}
          />
        </>
      )}
    </Card>
  )
}

function ProductNote({ p, empty }: { p: HealthProducts['rows'][number]; empty?: string }) {
  if (p.costMissing) return <Badge color="warning">Modal belum diisi</Badge>
  if (p.grossProfit < 0) return <Badge color="danger">Perlu diperbaiki</Badge>
  return empty ? <span className="text-sm text-default-secondary">{empty}</span> : null
}

function Line({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="min-w-0 text-default-secondary">{label}</span>
      <span className={`min-w-0 text-right tabular-nums text-default-primary [overflow-wrap:anywhere] ${strong ? 'font-semibold' : 'font-medium'}`}>
        {value}
      </span>
    </div>
  )
}

function StockCard({ h }: { h: Health }) {
  const s = h.stock
  if (s.items === 0)
    return (
      <Card variant="outlined" padding="medium" className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold text-default-primary">Stok</h2>
        <p className="text-sm text-default-secondary">Belum ada barang berstok.</p>
      </Card>
    )
  return (
    <Card variant="outlined" padding="medium" className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold text-default-primary">Stok</h2>
      <Line label="Stok rata-rata habis dalam" value={s.daysOfStock == null ? 'Belum bisa dihitung' : `${s.daysOfStock} hari`} />
      <Line label="Nilai semua stok" value={rupiah(s.value)} />
      <p className="mt-2 font-semibold text-default-primary">Stok lama tidak laku</p>
      <p className="text-sm text-default-secondary">Uang yang tertahan di barang yang tidak terjual.</p>
      {s.aging.map((a) => (
        <Line key={a.days} label={`${a.days} hari`} value={rupiah(a.value)} />
      ))}
    </Card>
  )
}

function KasbonCard({ h }: { h: Health }) {
  const k = h.kasbon
  const bad = k.buckets.late91To120 + k.buckets.late121To180 + k.buckets.lateOver180
  return (
    <Card variant="outlined" padding="medium" className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold text-default-primary">Kasbon</h2>
      <Line label="Sisa kasbon" value={rupiah(k.remaining)} />
      <Line label="Telat bayar" value={k.lateCount === 0 ? 'Tidak ada' : `${k.lateCount} kasbon, ${rupiah(k.late)}`} />
      <Line label="Macet (lebih dari 90 hari)" value={k.badCount === 0 ? 'Tidak ada' : `${k.badCount} kasbon, ${rupiah(k.bad)}`} />
      <Line label="Rata-rata lunas dalam" value={k.averageDaysToPay == null ? 'Belum ada yang lunas' : `${k.averageDaysToPay} hari`} />
      <SegmentedBar
        title="Sisa kasbon menurut telatnya"
        state={k.remaining === 0 ? 'empty' : 'ready'}
        emptyText="Tidak ada kasbon yang belum dibayar."
        palette="sequential"
        parts={[
          { label: 'Belum telat', value: k.buckets.current },
          { label: 'Telat 1 sampai 90 hari', value: k.buckets.late1To90 },
          { label: 'Macet', value: bad },
        ]}
        unit="rupiah"
        categoryLabel="Telat"
      />
      <p className="text-sm text-default-secondary">Nama pelanggan ada di layar Kasbon, tidak di rapor.</p>
    </Card>
  )
}

function PositionCard({ h }: { h: Health }) {
  const p = h.position
  return (
    <Card variant="outlined" padding="medium" className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold text-default-primary">Ringkasan posisi dari catatan POS</h2>
      <p className="text-sm text-default-secondary">
        Per {formatDay(p.asOf)}. Bukan neraca: aset tetap, pinjaman, dan modal tidak tercatat di POS.
      </p>
      <Line label="Kas toko" value={rupiah(p.storeCash)} />
      <Line label="Nilai stok" value={rupiah(p.stock)} />
      <Line label="Kasbon yang belum dibayar" value={rupiah(p.kasbon)} />
      <Line label="Utang ke pemasok" value={rupiah(p.supplierDebt)} />
    </Card>
  )
}

function RecordsCard({ h }: { h: Health }) {
  const q = h.dataQuality
  const m = q.revenueByMethod
  const share = (part: number) => {
    const v = shareOf(part, q.revenue)
    return v == null ? 'Belum ada' : `${v}%`
  }
  const manual = shareOf(q.manualPriceCount, q.salesCount)
  return (
    <Card variant="outlined" padding="medium" className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold text-default-primary">Seberapa lengkap catatan</h2>
      <p className="text-sm text-default-secondary">Dari {q.windowDays} hari terakhir.</p>
      <Line label="Jualan lewat QRIS atau EDC" value={share(m.debit + m.wallet + m.online)} />
      <Line label="Jualan tunai" value={share(m.cash)} />
      {m.kasbon > 0 && <Line label="Jualan kasbon" value={share(m.kasbon)} />}
      <Line label="Struk dibatalkan atau dikembalikan" value={String(q.voidCount)} />
      <Line label="Harga diubah manual" value={manual == null ? 'Belum ada' : `${manual}% jualan`} />
      <Line label="Riwayat data" value={historyLength(h.history.firstSaleDay, h.today)} />
      <p className="text-sm text-default-secondary">
        Syarat usaha aktif 6 bulan: {h.history.sixMonths ? 'terpenuhi' : 'belum terpenuhi'}.
      </p>
    </Card>
  )
}

type Download = { href: string; filename: string; what: string; done: string }

/** Fetches a file through the session route, saves it under the server's file name, then the toast or the error dialog. */
function useDownload({ href, filename, what, done }: Download) {
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const start = async () => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      const res = await fetch(href).catch(() => null)
      if (!res?.ok) {
        const body = res?.headers.get('content-type')?.includes('application/json')
          ? ((await res.json().catch(() => null)) as { message?: string } | null)
          : null
        showError(
          { status: res?.status ?? 0, error: body?.message },
          { action: `membuat ${what}`, fallback: `${what} belum bisa dibuat.`, retry: () => void start() },
        )
        return
      }
      const named = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1]
      const url = URL.createObjectURL(await res.blob())
      Object.assign(document.createElement('a'), { href: url, download: named ?? filename }).click()
      URL.revokeObjectURL(url)
      notifySuccess(done)
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return { busy, start }
}

/**
 * "Unduh CSV" (owner and admin) and "Unduh PDF untuk bank" (owner only, design 72 r2): the same figures as the
 * screen, through the session routes.
 */
function Downloads({ period }: { period: HealthPeriod }) {
  const owner = useIsOwner()
  const csv = useDownload({
    href: `/kesehatan-usaha/csv?months=${period}`,
    filename: 'kesehatan-usaha.csv',
    what: 'File CSV',
    done: 'File CSV rapor usaha diunduh',
  })
  const pdf = useDownload({
    href: `/kesehatan-usaha/pdf?months=${period}`,
    filename: 'rapor-usaha.pdf',
    what: 'PDF rapor',
    done: 'PDF rapor usaha diunduh',
  })
  // The page header's own action row lays these out (a nested row would be held to one button's height).
  return (
    <>
      <Button htmlType="button" type="outline" color="primary" width="auto" isLoading={csv.busy} onClick={() => void csv.start()}>
        Unduh CSV
      </Button>
      {owner && (
        <Button htmlType="button" width="auto" isLoading={pdf.busy} onClick={() => void pdf.start()}>
          Unduh PDF untuk bank
        </Button>
      )}
    </>
  )
}
