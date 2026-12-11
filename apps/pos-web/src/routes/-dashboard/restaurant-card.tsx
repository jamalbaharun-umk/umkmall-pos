import { Link, useRouter } from '@tanstack/react-router'
import { Card } from '@lapak/ui/compositions'
import { Badge } from '@lapak/ui/primitives'
import { firstOpenStep, startWords, stepsLeftText } from '../pengaturan/-restaurant'
import { loadRestaurantSetup } from '../pengaturan/-restaurant-api'
import { useWidget, type WidgetContext } from './use-widget'

/**
 * UMK-2385 design 74, screen 3: "Siapkan toko makan minum". Five steps with a word each (Selesai or Belum), a link to
 * the first open one, and nothing at all once the mode is off or every step is done (like Kelengkapan toko). A person
 * without catalog.manage gets 403 and no card.
 */
export function RestaurantSetupCard({ ctx }: { ctx: WidgetContext }) {
  const [state] = useWidget(ctx, 'memuat langkah Mode restoran', () => loadRestaurantSetup())
  const router = useRouter()
  if (state.status !== 'ready' || !state.data.visible) return null
  const s = state.data
  const next = firstOpenStep(s)
  // A step whose screen this build does not have yet (printer, kitchen stations) gets no link rather than a dead one.
  const reachable = next && Boolean((router.routesByPath as unknown as Record<string, unknown>)[next.to])
  return (
    <Card variant="outlined" padding="medium" className="flex flex-col gap-2 border-2 border-default-brand">
      <div>
        <p className="font-semibold text-default-primary">Siapkan toko makan minum</p>
        <p className="text-sm text-default-secondary">{stepsLeftText(s)}</p>
      </div>
      <ul className="flex flex-col">
        {s.steps.map((x) => (
          <li key={x.key} className="flex min-h-11 items-center justify-between gap-3 text-sm">
            <span className="min-w-0 text-default-primary">{x.label}</span>
            <Badge color={x.done ? 'success' : 'light'}>{x.done ? 'Selesai' : 'Belum'}</Badge>
          </li>
        ))}
      </ul>
      {next && reachable && (
        <Link to={next.to} className="inline-flex min-h-11 items-center font-semibold text-default-brand">
          {startWords(next)}
        </Link>
      )}
      <p className="text-sm text-default-secondary">Kartu ini hilang sendiri bila semua langkah selesai.</p>
    </Card>
  )
}
