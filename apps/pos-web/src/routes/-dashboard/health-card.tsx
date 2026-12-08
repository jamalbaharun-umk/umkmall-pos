import { Link } from '@tanstack/react-router'
import { Card } from '@umkmall/ui/compositions'
import { Alert, Badge, Button, Skeleton } from '@umkmall/ui/primitives'
import { ActionRow } from '@/components/action-row'
import { countLine, headline, historyText, periodText, STATUS_TONE, worstMetric } from '@/lib/business-health'
import { MetricAction } from '../kesehatan-usaha/-metric-action'
import { loadHealthSummary } from '../kesehatan-usaha/-api'
import { useWidget, type WidgetContext } from './use-widget'

/**
 * Design 72: "Kesehatan usaha" on the dashboard. The worst measure in one sentence, the count of statuses, and on a
 * wide card all seven measures in two columns. The same figures and words as the page (pos-api's summary).
 */
export function HealthCard({ ctx }: { ctx: WidgetContext }) {
  const [state, reload] = useWidget(ctx, 'memuat kesehatan usaha', () => loadHealthSummary())
  if (state.status === 'hidden') return null
  const title = <p className="font-semibold text-default-primary">Kesehatan usaha</p>
  if (state.status === 'loading')
    return (
      <Card variant="outlined" padding="medium" className="flex flex-col gap-3" aria-busy="true">
        {title}
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
      </Card>
    )
  if (state.status === 'error')
    return (
      <Card variant="outlined" padding="medium" className="flex flex-col gap-3">
        {title}
        <Alert variant="danger" size="small">
          Kesehatan usaha belum bisa dimuat.
        </Alert>
        <ActionRow align="start">
          <Button htmlType="button" type="outline" color="primary" width="auto" onClick={reload}>
            Coba lagi
          </Button>
        </ActionRow>
      </Card>
    )
  const h = state.data
  const details = (
    <Link to="/kesehatan-usaha" className="inline-flex min-h-11 items-center font-semibold text-default-brand">
      Lihat rincian
    </Link>
  )
  if (!h.history.enough)
    return (
      <Card variant="outlined" padding="medium" className="flex flex-col gap-2">
        {title}
        <p className="font-semibold text-default-primary">Butuh 3 bulan data</p>
        <p className="text-sm text-default-secondary">{historyText(h.history)}</p>
        <p className="text-sm text-default-secondary">Sampai itu, lihat laporan penjualan biasa.</p>
      </Card>
    )
  const worst = worstMetric(h)
  return (
    <Card variant="outlined" padding="medium" className="@container flex flex-col gap-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {title}
          <p className="text-sm text-default-secondary">{periodText('6', h.today)}</p>
        </div>
        <Badge color={STATUS_TONE[h.overall]}>{h.overallLabel}</Badge>
      </div>
      <p className="font-semibold text-default-primary">{headline(h, '6')}</p>
      {worst && <MetricAction k={worst.key} />}
      <p className="text-sm text-default-secondary">{countLine(h.metrics)}</p>
      {/* Desktop: the seven measures in two columns (design 72); a phone keeps the short card. */}
      <ul className="hidden gap-x-6 @2xl:grid @2xl:grid-cols-2">
        {h.metrics.map((m) => (
          <li key={m.key} className="flex min-h-11 items-center justify-between gap-3 text-sm">
            <span className="min-w-0 text-default-primary">{m.label}</span>
            <Badge color={STATUS_TONE[m.status]}>{m.statusLabel}</Badge>
          </li>
        ))}
      </ul>
      {details}
    </Card>
  )
}
