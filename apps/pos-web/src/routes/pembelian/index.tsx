import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import {
  Badge,
  Button,
  Card,
  Chip,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TextField,
} from '@umkmall/ui'
import { Empty, formatDate, LoadError, Page, Pending, rupiah } from '@/components/pos-page'
import { useCan } from '@/components/shell'
import { type DebtSummary, loadOrders, type OrderSearch, type OrderSummary } from './-api'
import { ListPager } from '@/components/list-pager'
import { pageOf, perPageOf } from '@/lib/paging'
import { QueuedPurchases } from './-outbox-panel'
import { asPayFilter, dueText, noMatchText, orderCode, PAY_FILTERS, type PayFilter, shortDay, statusBadge } from './-debt'
import { STATUS_OPTIONS } from './-ui'

// Lakasir's Purchasings list plus the debt to suppliers (UMK-1970, design feature 29): payment status and due date per
// purchase, the payment filters, and the debt summary. pos-api computes every figure.
const DAY = /^\d{4}-\d{2}-\d{2}$/
const STATUSES = ['draft', 'approved', 'cancelled'] as const

// Filters and page live in the address and are applied by pos-api (design 71).
export const Route = createFileRoute('/pembelian/')({
  validateSearch: (s: Record<string, unknown>): OrderSearch => ({
    pay: asPayFilter(s.pay) === 'semua' ? undefined : asPayFilter(s.pay),
    status: STATUSES.find((x) => x === s.status),
    from: typeof s.from === 'string' && DAY.test(s.from) ? s.from : undefined,
    to: typeof s.to === 'string' && DAY.test(s.to) ? s.to : undefined,
    page: pageOf(s.page),
    perPage: perPageOf(s.perPage),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadOrders({ data: deps }),
  component: OrdersPage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

const ALL = 'semua'

function OrderBadge({ o }: { o: OrderSummary }) {
  const b = statusBadge(o)
  return (
    <Badge color={b.tone}>
      {b.label}
    </Badge>
  )
}

function SummaryCards({ summary, onLate }: { summary: DebtSummary; onLate: () => void }) {
  const cards = [
    { label: 'Hutang ke pemasok', value: summary.total, hint: `${summary.openCount} pembelian belum lunas` },
    { label: 'Terlambat', value: summary.overdue, hint: `${summary.overdueCount} pembelian`, late: true },
    { label: 'Jatuh tempo 7 hari', value: summary.dueSoon, hint: 'Termasuk hari ini' },
  ]
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
      {cards.map((c, i) => (
        <Card key={c.label} variant="outlined" padding="medium" className={i === 2 ? 'max-md:col-span-2' : ''}>
          <p className="text-sm text-default-secondary">{c.label}</p>
          <p className={`mt-1 text-xl font-bold md:text-2xl ${c.late && c.value > 0 ? 'text-default-error' : 'text-default-primary'}`}>
            {rupiah(c.value)}
          </p>
          {c.late && c.value > 0 ? (
            <button type="button" className="mt-1 text-xs text-default-secondary underline" onClick={onLate}>
              Lihat yang terlambat
            </button>
          ) : (
            <p className="mt-1 text-xs text-default-secondary">{c.hint}</p>
          )}
        </Card>
      ))}
    </div>
  )
}

function OrdersPage() {
  const canManage = useCan('purchasing.manage')
  const { orders, summary, total, page, perPage } = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const go = useNavigate({ from: '/pembelian/' })
  const pay: PayFilter = search.pay ?? 'semua'
  const status = search.status ?? ALL
  const from = search.from ?? ''
  const to = search.to ?? ''
  // A filter change starts again at page 1 and keeps the page size.
  const filter = (next: Partial<OrderSearch>) => void go({ search: (s) => ({ ...s, ...next, page: undefined }) })
  const setPay = (v: PayFilter) => filter({ pay: v === 'semua' ? undefined : v })
  const setStatus = (v: string) => filter({ status: STATUSES.find((x) => x === v) })
  const setFrom = (v: string) => filter({ from: v || undefined })
  const setTo = (v: string) => filter({ to: v || undefined })
  const filtered = !!(search.pay || search.status || search.from || search.to)
  const shown = orders
  const open = (id: string) => void navigate({ to: '/pembelian/$id', params: { id } })
  const reset = () => void go({ search: (s) => ({ perPage: s.perPage }) })
  const money = (n: number | null | undefined) => (n === undefined || n === null ? 'Belum' : rupiah(n))

  return (
    <Page
      crumbs={[{ label: 'Pembelian', to: '/pembelian' }, { label: 'Daftar' }]}
      title="Pembelian"
      actions={
        canManage && (
          <Button width="auto" asChild>
            <Link to="/pembelian/baru">Pembelian baru</Link>
          </Button>
        )
      }
    >
      <QueuedPurchases />
      {summary && (total > 0 || filtered) && <SummaryCards summary={summary} onLate={() => setPay('terlambat')} />}
      <Card variant="outlined" padding="none">
        <div className="flex flex-col gap-3 p-4">
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Status bayar">
            {PAY_FILTERS.map((f) => (
              <Chip key={f.value} state={pay === f.value ? 'active' : 'default'} onClick={() => setPay(f.value)}>
                {f.label}
              </Chip>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end">
            <div className="col-span-2 sm:w-44">
              <Select
                label="Status pembelian"
                size="small"
                options={[{ value: ALL, label: 'Semua' }, ...STATUS_OPTIONS]}
                value={status}
                onValueChange={setStatus}
              />
            </div>
            <div className="sm:w-44">
              <TextField label="Dari tanggal" type="date" size="small" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="sm:w-44">
              <TextField
                label="Sampai tanggal"
                type="date"
                size="small"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                error={from && to && to < from ? 'Harus sama atau setelah tanggal awal' : undefined}
              />
            </div>
          </div>
        </div>
        {total === 0 && !filtered ? (
          <Empty kind="box"
            title="Belum ada pembelian"
            hint="Catat pembelian pertama dari pemasok. Stok bertambah saat pembelian disetujui."
            action={
              canManage && (
                <Button width="auto" asChild>
                  <Link to="/pembelian/baru">Buat pembelian</Link>
                </Button>
              )
            }
          />
        ) : total === 0 ? (
          <Empty kind="search"
            title={noMatchText(pay)}
            hint="Ubah filter untuk melihat pembelian lain."
            action={
              <Button width="auto" type="outline" color="light" onClick={reset}>
                Tampilkan semua
              </Button>
            }
          />
        ) : (
          <>
            {/* Phone: one card per purchase, the remaining debt on the right (design screen 1). */}
            <ul className="divide-y divide-default-primary border-t border-default-primary md:hidden">
              {shown.map((o) => (
                <li key={o.id}>
                  <Link
                    to="/pembelian/$id"
                    params={{ id: o.id }}
                    className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-default-secondary"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-default-primary [overflow-wrap:anywhere]">
                        {orderCode(o)} · {o.supplierName}
                      </p>
                      <p className="text-sm text-default-secondary">
                        {[o.total === undefined ? null : rupiah(o.total), o.dueDate ? `jatuh tempo ${shortDay(o.dueDate)}` : null]
                          .filter(Boolean)
                          .join(' · ') || formatDate(o.createdAt)}
                      </p>
                      <div className="mt-1">
                        <OrderBadge o={o} />
                      </div>
                    </div>
                    {o.remaining !== undefined && o.remaining !== null && (
                      <p className="shrink-0 font-semibold text-default-primary">{rupiah(o.remaining)}</p>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
            <div className="max-md:hidden">
              <Table density="comfortable">
                <TableHeader>
                  <TableRow>
                    <TableHead>No</TableHead>
                    <TableHead>Pemasok</TableHead>
                    <TableHead className="max-xl:hidden">Tanggal</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Dibayar</TableHead>
                    <TableHead className="text-right">Sisa</TableHead>
                    <TableHead>Jatuh tempo</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((o) => (
                    <TableRow
                      key={o.id}
                      tabIndex={0}
                      className="cursor-pointer"
                      onClick={() => open(o.id)}
                      onKeyDown={(e) => e.key === 'Enter' && open(o.id)}
                    >
                      <TableCell className="font-medium whitespace-nowrap">{orderCode(o)}</TableCell>
                      <TableCell>{o.supplierName}</TableCell>
                      <TableCell className="whitespace-nowrap max-xl:hidden">{formatDate(o.createdAt)}</TableCell>
                      <TableCell className="text-right">{money(o.total)}</TableCell>
                      <TableCell className="text-right">{o.status === 'approved' ? money(o.paid) : 'Belum'}</TableCell>
                      <TableCell className="text-right font-semibold">{money(o.remaining)}</TableCell>
                      <TableCell className="whitespace-nowrap" title={dueText(o) ?? undefined}>
                        {o.dueDate ? shortDay(o.dueDate) : 'Tanpa'}
                      </TableCell>
                      <TableCell>
                        <OrderBadge o={o} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
        <ListPager
          page={page}
          perPage={perPage}
          total={total}
          shown={orders.length}
          noun="pembelian"
          onPage={(n) => void go({ search: (s) => ({ ...s, page: n > 1 ? n : undefined }) })}
          onPerPage={(n) => void go({ search: (s) => ({ ...s, perPage: n, page: undefined }) })}
        />
      </Card>
    </Page>
  )
}
