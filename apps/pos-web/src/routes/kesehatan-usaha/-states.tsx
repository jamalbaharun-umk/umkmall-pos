import { Link, useRouter } from '@tanstack/react-router'
import { Button, Skeleton } from '@umkmall/ui/primitives'
import { Empty, Panel } from '@/components/page'
import { looksOffline } from '@/lib/offline-error'
import { REPORT_FORBIDDEN } from '../laporan/-api'
import { REPORT_OFFLINE } from '../laporan/-offline'
import { ReportError, ReportLayout } from '../laporan/-ui'
import { LoadingNote } from '@/components/illustration'

const TITLE = 'Kesehatan usaha'

/** V3-72-06: the page's own skeleton while the report loads (the card, the measures, the charts). */
export function HealthPending() {
  return (
    <ReportLayout title={TITLE}>
      <div role="status" className="flex flex-col gap-4">
        <LoadingNote label="Menyiapkan rapor" />
        <Skeleton className="h-11 w-72 max-w-full" />
        <Skeleton className="h-40 w-full" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-36 w-full" />
          ))}
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    </ReportLayout>
  )
}

/**
 * V3-72-07: the designed failure state, "Rapor belum bisa dimuat" with Tutup and Muat ulang. No signal and no access
 * keep the shared report states.
 */
export function HealthError({ message, error }: { message?: string; error?: unknown }) {
  const router = useRouter()
  if (message === REPORT_OFFLINE || message === REPORT_FORBIDDEN || looksOffline(error ?? message))
    return <ReportError message={message} error={error} />
  return (
    <ReportLayout title={TITLE}>
      <Panel>
        <Empty kind="error"
          title="Rapor belum bisa dimuat"
          action={
            <>
              <Button asChild type="outline" color="light" width="auto">
                <Link to="/">Tutup</Link>
              </Button>
              <Button htmlType="button" width="auto" onClick={() => void router.invalidate()}>
                Muat ulang
              </Button>
            </>
          }
        >
          {message ?? 'Server sedang sibuk atau ada gangguan. Coba muat ulang sebentar lagi.'}
        </Empty>
      </Panel>
    </ReportLayout>
  )
}
