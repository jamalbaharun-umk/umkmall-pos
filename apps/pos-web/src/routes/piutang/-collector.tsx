import { Link } from '@tanstack/react-router'
import { Card } from '@umkmall/ui'
import { Badge, Icon } from '@umkmall/ui/primitives'
import type { ReceivableSummary } from '../pelanggan/-api'
import { Empty, formatDay, Page, rupiah } from '../pelanggan/-ui'
import { collectorRows } from './-collector-rows'

/**
 * UMK-2151/2152, design 52: the landing screen of someone who only collects kasbon. The customers who still owe, one
 * tappable row each, and the cash they hold and have not handed over; none of the admin table, search or reminders.
 */
export function CollectorHome({ rows, held }: { rows: ReceivableSummary[]; held: number | null }) {
  const open = collectorRows(rows)
  return (
    <Page title="Penagihan" crumbs={[{ label: 'Penagihan' }]}>
      <p className="text-default-secondary">Anda bertugas menagih kasbon.</p>
      {held !== null && (
        <Card variant="outlined" padding="large" data-guide="penagih-dipegang">
          <p className="text-sm text-default-secondary">Uang tunai di tangan Anda</p>
          <p className="text-2xl font-bold text-default-primary">{rupiah(held)}</p>
        </Card>
      )}
      {open.length === 0 ? (
        <Empty kind="people" title="Belum ada kasbon untuk ditagih">Daftar muncul saat ada pelanggan yang berutang.</Empty>
      ) : (
        <ul className="space-y-2" aria-label="Kasbon yang bisa ditagih">
          {open.map((r) => (
            <li key={r.id}>
              <Link
                to="/piutang/$id"
                params={{ id: r.id }}
                className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-default-primary p-3"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium text-default-primary">{r.memberName}</span>
                  <span className="block text-xs text-default-secondary">
                    Penjualan #{r.saleNumber} · jatuh tempo {formatDay(r.dueDate)}
                  </span>
                  {r.overdueDays > 0 && (
                    <Badge color="danger">
                      Terlambat {r.overdueDays} hari
                    </Badge>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-2 font-bold text-default-brand">
                  {rupiah(r.rest)}
                  <Icon name="chevron-right" size="sm" aria-hidden />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Page>
  )
}
