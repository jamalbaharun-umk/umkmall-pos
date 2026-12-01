import { QueuedSalesBadge } from '../kasir/-sale-outbox-panel'
import { Link, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, type ReactNode } from 'react'
import { Alert, Button } from '@umkmall/ui/primitives'
import { ScrollCue } from '@/components/scroll-cue'
import { Forbidden, Page, PageLoading } from '@/components/page'
import { PERMISSION_LABELS } from '../staf/-permission-help'
import { REPORT_FORBIDDEN } from './-api'
import { SCROLL_ROW, scrollActiveIntoView } from '@/lib/scroll-row'
import { REPORTS } from './-reports'

/** Lakasir's report pages share a tab row listing every report (HasReportPageSidebar renders it on top). */
export function ReportLayout({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  const row = useRef<HTMLElement>(null)
  // The row starts at its left edge: bring the current report's tab into view (a phone shows 2 or 3 tabs).
  useEffect(() => scrollActiveIntoView(row.current), [title])
  return (
    <Page title={title} crumbs={[{ label: 'Laporan', to: '/laporan' }, { label: title }]} actions={actions}>
      <ScrollCue className="print:hidden">
      <nav ref={row} aria-label="Laporan" className={`flex gap-1 rounded-xl bg-default-primary p-1 ${SCROLL_ROW} sm:flex-wrap`}>
        <Link to="/laporan" activeOptions={{ exact: true }} className="whitespace-nowrap rounded-lg px-3 py-2 hover:bg-weak-brand" activeProps={{ className: 'bg-weak-brand font-medium text-default-brand' }} inactiveProps={{ className: 'text-default-primary' }}>
          Semua laporan
        </Link>
        {Object.entries(REPORTS).map(([jenis, r]) => (
          <Link key={jenis} to="/laporan/$jenis" params={{ jenis }} className="whitespace-nowrap rounded-lg px-3 py-2 hover:bg-weak-brand" activeProps={{ className: 'bg-weak-brand font-medium text-default-brand' }} inactiveProps={{ className: 'text-default-primary' }}>
            {r.title}
          </Link>
        ))}
        <Link to="/laporan/penjualan-pengeluaran" search={{ scale: 'day', metric: 'both' }} className="whitespace-nowrap rounded-lg px-3 py-2 hover:bg-weak-brand" activeProps={{ className: 'bg-weak-brand font-medium text-default-brand' }} inactiveProps={{ className: 'text-default-primary' }}>
          Penjualan dan pengeluaran
        </Link>
        <Link to="/laporan/untung-rugi" search={{ period: 'today' }} className="whitespace-nowrap rounded-lg px-3 py-2 hover:bg-weak-brand" activeProps={{ className: 'bg-weak-brand font-medium text-default-brand' }} inactiveProps={{ className: 'text-default-primary' }}>
          Untung rugi
        </Link>
        <Link to="/laporan/kasbon" className="whitespace-nowrap rounded-lg px-3 py-2 hover:bg-weak-brand" activeProps={{ className: 'bg-weak-brand font-medium text-default-brand' }} inactiveProps={{ className: 'text-default-primary' }}>
          Laporan kasbon
        </Link>
      </nav>
      </ScrollCue>
      <QueuedSalesBadge />
      {children}
    </Page>
  )
}

export const ReportPending = PageLoading

export function ReportError({ message }: { message?: string }) {
  const router = useRouter()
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
