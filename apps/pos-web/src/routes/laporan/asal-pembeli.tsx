import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Button, SegmentedControl } from '@umkmall/ui/primitives'
import { Card } from '@umkmall/ui/compositions'
import { Empty, Panel } from '@/components/page'
import { useCan } from '@/components/shell'
import { PdfButton } from './-pdf-button'
import { rangeLabel } from './-pdf'
import { loadBuyerSources, rupiah } from './-api'
import { asSourcePeriod, barScale, barWidth, isEmptyReport, salesText, SOURCE_PERIODS, unsetShare, type BuyerSourceReport } from './-asal-pembeli'
import { ReportError, ReportLayout, ReportPending } from './-ui'
import { offlineSafe } from './-offline'

// V3-08 (design 68) "Omzet per asal pembeli": revenue without tax and the number of sales per source the till
// recorded. Completed sales only, by paid date; "Tidak diisi" (no source) in grey, last. The PDF is made by pos-api.
export const Route = createFileRoute('/laporan/asal-pembeli')({
  // Optional, so a plain link opens this month.
  validateSearch: (s: Record<string, unknown>): { period?: 'last_month' } =>
    asSourcePeriod(s.period) === 'last_month' ? { period: 'last_month' } : {},
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => offlineSafe(loadBuyerSources({ data: asSourcePeriod(deps.period) })),
  component: BuyerSourcesPage,
  pendingComponent: ReportPending,
  errorComponent: ({ error }) => <ReportError error={error} />,
})

function BuyerSourcesPage() {
  const result = Route.useLoaderData()
  const period = asSourcePeriod(Route.useSearch().period)
  const navigate = useNavigate()
  if (!result.ok) return <ReportError message={result.error} />
  const r = result.data
  const empty = isEmptyReport(r)
  return (
    <ReportLayout
      title="Omzet per asal pembeli"
      actions={empty ? undefined : <PdfButton jenis="asal-pembeli" query={{ from: r.from, to: r.to }} label={rangeLabel(r.from, r.to)} />}
    >
      <SegmentedControl
        aria-label="Periode"
        className="max-w-md"
        options={SOURCE_PERIODS}
        value={period}
        onChange={(value) =>
          void navigate({ to: '/laporan/asal-pembeli', search: value === 'last_month' ? { period: value } : {} })
        }
      />
      {empty ? <NoSources enabled={r.enabled} /> : <Sources r={r} />}
    </ReportLayout>
  )
}

function NoSources({ enabled }: { enabled: boolean | null }) {
  const canSet = useCan('catalog.manage')
  // g68d: with the setting already on, "Nyalakan" was wrong; say where the cashier picks it instead.
  if (enabled)
    return (
      <Panel>
        <Empty kind="receipt" title="Belum ada penjualan dengan asal pembeli di periode ini">
          Catat asal pembeli sudah menyala. Kasir memilihnya di layar bayar, di baris Pembeli tahu dari, sebelum menekan Bayar.
        </Empty>
      </Panel>
    )
  return (
    <Panel>
      <Empty kind="receipt"
        title="Belum ada penjualan dengan asal pembeli di periode ini"
        action={
          canSet ? (
            <Button asChild type="outline" color="primary" width="auto">
              <Link to="/pengaturan" search={{ tab: 'aplikasi' }}>
                Ke Pengaturan
              </Link>
            </Button>
          ) : undefined
        }
      >
        Nyalakan Catat asal pembeli di Pengaturan, lalu kasir bisa memilihnya di layar bayar.
      </Empty>
    </Panel>
  )
}

function Sources({ r }: { r: BuyerSourceReport }) {
  const max = barScale(r.rows)
  return (
    <Card variant="outlined" padding="medium" className="flex max-w-2xl flex-col gap-4">
      <p className="text-sm text-default-secondary">
        {salesText(r.totals.sales, false)}, omzet tanpa pajak{' '}
        <span className="font-semibold text-default-primary">{rupiah(r.totals.revenue)}</span>
      </p>
      <ul className="flex flex-col gap-3">
        {r.rows.map((x) => {
          const unset = x.source === 'unset'
          return (
            <li key={x.source} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className={unset ? 'text-default-secondary' : 'text-default-primary'}>{x.label}</span>
                <span className="whitespace-nowrap tabular-nums text-default-secondary">
                  {rupiah(x.revenue)} · <span className="sm:hidden">{salesText(x.sales, true)}</span>
                  <span className="max-sm:hidden">{salesText(x.sales, false)}</span>
                </span>
              </div>
              {unset ? (
                <p className="text-xs text-default-secondary">{unsetShare(x.revenue, r.totals.revenue)}</p>
              ) : (
                <div
                  className="h-2 w-full overflow-hidden rounded-full bg-default-secondary"
                  role="img"
                  aria-label={`${x.label}: ${rupiah(x.revenue)}, ${salesText(x.sales, false)}`}
                >
                  <div className="h-full rounded-full bg-default-brand" style={{ width: `${barWidth(x.revenue, max)}%` }} />
                </div>
              )}
            </li>
          )
        })}
      </ul>
      <p className="text-xs text-default-secondary">
        <span className="sm:hidden">Angka kedua: jumlah penjualan. </span>Tidak diisi: penjualan tanpa pilihan asal, ditulis sebagai bagian dari omzet. Hanya
        penjualan selesai; struk yang dibatalkan tidak dihitung.
      </p>
    </Card>
  )
}
