import { QueuedSalesBadge } from '../kasir/-sale-outbox-panel'
import { Link, useRouter, useRouterState } from '@tanstack/react-router'
import { type ReactNode } from 'react'
import { Alert, Button, Select } from '@umkmall/ui/primitives'
import { Forbidden, Page, PageLoading } from '@/components/page'
import { OfflineNotice } from '@/components/offline-notice'
import { looksOffline } from '@/lib/offline-error'
import { REPORT_OFFLINE } from './-offline'
import { PERMISSION_LABELS } from '../staf/-permission-help'
import { REPORT_FORBIDDEN } from './-api'
import { REPORTS } from './-reports'
import { currentReport, REPORT_LINKS } from './-report-links'

/** Lakasir's report pages share a tab row listing every report (HasReportPageSidebar renders it on top). */
export function ReportLayout({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  const router = useRouter()
  const pathname = useRouterState({ select: (st) => st.location.pathname })
  const current = currentReport(pathname)
  return (
    <Page title={title} crumbs={[{ label: 'Laporan', to: '/laporan' }, { label: title }]} actions={actions}>
      {/* R10 a8-04/06: on a phone the eight reports are one dropdown instead of a strip that scrolls sideways. */}
      <div className="sm:hidden print:hidden">
        <Select
          label="Laporan"
          size="small"
          options={REPORT_LINKS.map((l) => ({ value: l.href, label: l.label }))}
          value={current}
          onValueChange={(href) => void router.history.push(href)}
        />
      </div>
      <nav aria-label="Laporan" className="flex flex-wrap gap-1 rounded-xl bg-default-primary p-1 max-sm:hidden print:hidden">
        <Link to="/laporan" activeOptions={{ exact: true }} className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3 py-2 hover:bg-weak-brand" activeProps={{ className: 'bg-weak-brand font-medium text-default-brand' }} inactiveProps={{ className: 'text-default-primary' }}>
          Semua laporan
        </Link>
        {Object.entries(REPORTS).map(([jenis, r]) => (
          <Link key={jenis} to="/laporan/$jenis" params={{ jenis }} className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3 py-2 hover:bg-weak-brand" activeProps={{ className: 'bg-weak-brand font-medium text-default-brand' }} inactiveProps={{ className: 'text-default-primary' }}>
            {r.title}
          </Link>
        ))}
        <Link to="/laporan/penjualan-pengeluaran" search={{ scale: 'day', metric: 'both' }} className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3 py-2 hover:bg-weak-brand" activeProps={{ className: 'bg-weak-brand font-medium text-default-brand' }} inactiveProps={{ className: 'text-default-primary' }}>
          Penjualan dan pengeluaran
        </Link>
        <Link to="/laporan/untung-rugi" search={{ period: 'today' }} className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3 py-2 hover:bg-weak-brand" activeProps={{ className: 'bg-weak-brand font-medium text-default-brand' }} inactiveProps={{ className: 'text-default-primary' }}>
          Untung rugi
        </Link>
        <Link to="/laporan/kasbon" className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3 py-2 hover:bg-weak-brand" activeProps={{ className: 'bg-weak-brand font-medium text-default-brand' }} inactiveProps={{ className: 'text-default-primary' }}>
          Laporan kasbon
        </Link>
        <Link to="/laporan/asal-pembeli" className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3 py-2 hover:bg-weak-brand" activeProps={{ className: 'bg-weak-brand font-medium text-default-brand' }} inactiveProps={{ className: 'text-default-primary' }}>
          Omzet per asal pembeli
        </Link>
        <Link to="/laporan/hasil-promosi" className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3 py-2 hover:bg-weak-brand" activeProps={{ className: 'bg-weak-brand font-medium text-default-brand' }} inactiveProps={{ className: 'text-default-primary' }}>
          Hasil promosi
        </Link>
        <Link to="/kesehatan-usaha" className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3 py-2 hover:bg-weak-brand" activeProps={{ className: 'bg-weak-brand font-medium text-default-brand' }} inactiveProps={{ className: 'text-default-primary' }}>
          Kesehatan usaha
        </Link>
      </nav>
      <QueuedSalesBadge />
      {children}
    </Page>
  )
}

export const ReportPending = PageLoading

export function ReportError({ message, error }: { message?: string; error?: unknown }) {
  const router = useRouter()
  // g69c-01: no signal is not a fault of the report. Say so, and load again by itself when the signal returns.
  if (message === REPORT_OFFLINE || (message !== REPORT_FORBIDDEN && looksOffline(error ?? message)))
    return (
      <ReportLayout title="Laporan">
        <OfflineNotice />
      </ReportLayout>
    )
  // F9-06: a cashier without reports.view gets the shared no-access page, never "Coba lagi".
  if (message === REPORT_FORBIDDEN)
    // R9-a9-01: no tab row of report names above the refusal.
    return (
      <Page title="Laporan">
        <Forbidden permission={PERMISSION_LABELS['reports.view']} />
      </Page>
    )
  return (
    <ReportLayout title="Laporan">
      <Alert
        variant="danger"
        action={
          <Button type="outline" color="primary" size="small" width="auto" onClick={() => void router.invalidate()}>
            Coba lagi
          </Button>
        }
      >
        <strong>Laporan belum bisa dimuat.</strong> {message ?? 'Coba muat ulang halaman ini sebentar lagi.'}
      </Alert>
    </ReportLayout>
  )
}
