import { Alert, SegmentedControl } from '@lapak/ui/primitives'
import { useCallback, useEffect, useRef, useState } from 'react'
import { OfflineNotice } from '@/components/offline-notice'
import { looksOffline } from '@/lib/offline-error'
import { ScrollCue } from '@/components/scroll-cue'
import { showError, type FailureLike } from '@/lib/feedback'
import { SCROLL_ROW } from '@/lib/scroll-row'
import {
  AgingCard,
  CostRiseCard,
  DashboardHighlight,
  ExpensesCard,
  ExpiringCard,
  Headline,
  HourlyCard,
  LowStockCard,
  UnsoldCard,
  PaymentCard,
  TopProductsCard,
  TrendCard,
  useAging,
  useLowStock,
  useOverview,
} from './cards'
import { HealthCard } from './health-card'
import { CatalogOrdersCard } from './catalog-orders-card'
import { HomeShortcuts } from '@/components/shell'
import { RestaurantSetupCard } from './restaurant-card'
import type { WidgetContext } from './use-widget'
import { PERIODS, type Period } from './wording'

/**
 * The dashboard's widgets (design feature 35): the headline figures and a chart card each. Mounted only for an actor
 * holding `reports.view`. The period control moves the headline and the trend; the other cards are fixed as in the design.
 * Each card loads and fails on its own; the first failure of a round opens the shared error dialog, whose "Coba lagi"
 * asks every card again.
 */
export function DashboardWidgets() {
  const [period, setPeriod] = useState<Period>('today')
  const [version, setVersion] = useState(0)
  const shownFor = useRef(-1)
  const versionRef = useRef(0)
  versionRef.current = version
  const reloadAll = useCallback(() => setVersion((v) => v + 1), [])
  // R9 a8-02: no signal is not an error of the dashboard. Reads say so plainly (never the save-style sheet), the last
  // figures stay, and every card asks again when the signal returns.
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    const down = () => setOffline(true)
    const up = () => {
      setOffline(false)
      reloadAll()
    }
    if (!navigator.onLine) down()
    window.addEventListener('offline', down)
    window.addEventListener('online', up)
    return () => {
      window.removeEventListener('offline', down)
      window.removeEventListener('online', up)
    }
  }, [reloadAll])
  const fail = useCallback(
    (failure: FailureLike, action: string) => {
      if ((failure as { offline?: boolean }).offline || looksOffline(null)) return setOffline(true)
      if (shownFor.current === versionRef.current) return
      shownFor.current = versionRef.current
      showError(failure, {
        action: 'memuat widget',
        retry: reloadAll,
        fallback: `Gagal ${action}.`,
      })
    },
    [reloadAll],
  )
  const ctx: WidgetContext = { version, fail }
  const overview = useOverview(ctx, period)
  const lowStock = useLowStock(ctx)
  const aging = useAging(ctx)
  // Nothing to show yet and no signal: the same screen as every page that needs signal.
  if (offline && overview[0].status !== 'ready') return <OfflineNotice onRetry={reloadAll} />
  return (
    // R9 a8-01: columns follow the width the dashboard has, not the screen's, so a tablet with the side menu open
    // (about 480 px of content at 800) gets one column instead of two squeezed ones.
    <div className="@container flex flex-col gap-4">
      {offline && (
        <Alert variant="warning" size="small" role="status">
          Tidak ada sinyal. Angka terakhir ditampilkan dan dimuat ulang sendiri saat sinyal kembali.
        </Alert>
      )}
      <div data-guide="dashboard-period">
        <ScrollCue>
          <SegmentedControl aria-label="Periode" className={SCROLL_ROW} options={PERIODS} value={period} onChange={setPeriod} />
        </ScrollCue>
      </div>
      <Headline
        overview={overview}
        period={period}
        ctx={ctx}
        afterHero={
          <>
            <HomeShortcuts />
            <DashboardHighlight aging={aging} lowStock={lowStock} />
          </>
        }
      />
      <CatalogOrdersCard ctx={ctx} />
      <RestaurantSetupCard ctx={ctx} />
      <HealthCard ctx={ctx} />
      <div className="grid gap-4 @2xl:grid-cols-2 @4xl:grid-cols-3">
        <TrendCard overview={overview} period={period} />
        <HourlyCard ctx={ctx} />
        <PaymentCard ctx={ctx} />
        <TopProductsCard ctx={ctx} />
        <LowStockCard widget={lowStock} />
        <ExpiringCard ctx={ctx} />
        <UnsoldCard ctx={ctx} />
        <AgingCard widget={aging} />
        <ExpensesCard ctx={ctx} />
        <CostRiseCard ctx={ctx} />
      </div>
    </div>
  )
}
