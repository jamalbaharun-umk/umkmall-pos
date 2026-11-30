import { Link } from '@tanstack/react-router'
import { Button, Card } from '@umkmall/ui'
import type { ReceivableSummary } from '../pelanggan/-api'
import { Empty, Page, rupiah } from '../pelanggan/-ui'

/**
 * UMK-2151/2152, design 52: the landing screen of someone who only collects kasbon. The customers who still owe, one
 * tappable row each, and the cash they hold and have not handed over; none of the admin table, search or reminders.
 */
export function CollectorHome({ rows, held }: { rows: ReceivableSummary[]; held: number | null }) {
  const open = rows.filter((r) => r.rest > 0)
  return (
    <Page title="Penagihan" crumbs={[{ label: 'Penagihan' }]}>
      <p className="text-default-secondary">Anda bertugas menagih kasbon.</p>
      {open.length === 0 ? (
        <Empty title="Belum ada kasbon untuk ditagih">Daftar muncul saat ada pelanggan yang berutang.</Empty>
      ) : (
        <ul className="space-y-2" aria-label="Kasbon yang bisa ditagih">
          {open.map((r) => (
            <li key={r.id}>
              <Link
                to="/piutang/$id"
                params={{ id: r.id }}
                className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-default-primary p-3"
              >
                <span className="min-w-0 truncate font-medium text-default-primary">{r.memberName}</span>
                <span className="shrink-0 font-bold text-default-brand">{rupiah(r.rest)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {held !== null && (
        <Card variant="outlined" padding="large" data-guide="penagih-dipegang">
          <p className="text-sm text-default-secondary">Dipegang Anda, belum disetor</p>
          <p className="text-2xl font-bold text-default-primary">{rupiah(held)}</p>
        </Card>
      )}
      {open.length > 0 && (
        <Button asChild width="full" size="large">
          <Link to="/piutang/$id" params={{ id: open[0].id }}>
            Terima pembayaran
          </Link>
        </Button>
      )}
    </Page>
  )
}
