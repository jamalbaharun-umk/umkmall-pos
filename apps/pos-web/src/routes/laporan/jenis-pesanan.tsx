import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Button, SegmentedControl } from '@lapak/ui/primitives'
import { Card } from '@lapak/ui/compositions'
import { Empty, Panel } from '@/components/page'
import { useCan } from '@/components/shell'
import { loadOrderTypes, rupiah } from './-api'
import { asSourcePeriod, barWidth, salesText, SOURCE_PERIODS } from './-asal-pembeli'
import { isEmptyOrderReport, ojolTotal, shownRows, type OrderTypeReport } from './-jenis-pesanan'
import { ReportError, ReportLayout, ReportPending } from './-ui'
import { offlineSafe } from './-offline'

// UMK-2385 design 76 "Omzet per jenis pesanan": revenue without tax and the number of sales per order type, each ojol
// app on its own line. Completed sales only, by paid date; "Tanpa jenis" (sold before the order types were on) last.
export const Route = createFileRoute('/laporan/jenis-pesanan')({
  validateSearch: (s: Record<string, unknown>): { period?: 'last_month' } =>
    asSourcePeriod(s.period) === 'last_month' ? { period: 'last_month' } : {},
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => offlineSafe(loadOrderTypes({ data: asSourcePeriod(deps.period) })),
  component: OrderTypesPage,
  pendingComponent: ReportPending,
  errorComponent: ({ error }) => <ReportError error={error} />,
})

function OrderTypesPage() {
  const result = Route.useLoaderData()
  const period = asSourcePeriod(Route.useSearch().period)
  const navigate = useNavigate()
  if (!result.ok) return <ReportError message={result.error} />
  const r = result.data
  return (
    <ReportLayout title="Omzet per jenis pesanan">
      <SegmentedControl
        aria-label="Periode"
        className="max-w-md"
        options={SOURCE_PERIODS}
        value={period}
        onChange={(value) =>
          void navigate({ to: '/laporan/jenis-pesanan', search: value === 'last_month' ? { period: value } : {} })
        }
      />
      {isEmptyOrderReport(r) ? <NoOrderTypes /> : <Kinds r={r} />}
    </ReportLayout>
  )
}

function NoOrderTypes() {
  const canSet = useCan('catalog.manage')
  return (
    <Panel>
      <Empty
        kind="receipt"
        title="Belum ada penjualan dengan jenis pesanan di periode ini"
        action={
          canSet ? (
            <Button asChild type="outline" color="primary" width="auto">
              <Link to="/pengaturan/mode-restoran">Ke Mode restoran</Link>
            </Button>
          ) : undefined
        }
      >
        Nyalakan Jenis pesanan di Mode restoran, lalu kasir memilih Makan di sini, Bungkus, atau Ojol untuk tiap pesanan.
      </Empty>
    </Panel>
  )
}

function Kinds({ r }: { r: OrderTypeReport }) {
  const rows = shownRows(r)
  const max = Math.max(0, ...rows.filter((x) => x.kind !== 'unset').map((x) => x.revenue))
  const ojol = ojolTotal(r)
  return (
    <Card variant="outlined" padding="medium" className="flex max-w-2xl flex-col gap-4">
      <p className="text-sm text-default-secondary">
        {salesText(r.totals.sales, false)}, omzet tanpa pajak{' '}
        <span className="font-semibold text-default-primary">{rupiah(r.totals.revenue)}</span>
        {ojol.sales > 0 && (
          <>
            . Semua ojol: <span className="font-semibold text-default-primary">{rupiah(ojol.revenue)}</span>
          </>
        )}
      </p>
      <ul className="flex flex-col gap-3">
        {rows.map((x) => {
          const unset = x.kind === 'unset'
          return (
            <li key={x.kind} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className={unset ? 'text-default-secondary' : 'text-default-primary'}>
                  {x.ojol ? `Ojol, ${x.label}` : x.label}
                </span>
                <span className="whitespace-nowrap tabular-nums text-default-secondary">
                  {rupiah(x.revenue)} · <span className="sm:hidden">{salesText(x.sales, true)}</span>
                  <span className="max-sm:hidden">{salesText(x.sales, false)}</span>
                </span>
              </div>
              {!unset && (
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
        <span className="sm:hidden">Angka kedua: jumlah penjualan. </span>Omzet ojol memakai harga ojol yang dibayar
        lewat aplikasi. Hanya penjualan selesai; struk yang dibatalkan tidak dihitung.
      </p>
    </Card>
  )
}
