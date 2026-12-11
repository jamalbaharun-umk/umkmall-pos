import { createFileRoute, Link, useNavigate, useRouter } from '@tanstack/react-router'
import {
  Badge,
  Button,
  Card,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsList,
  TabsTrigger,
  TextField,
} from '@umkmall/ui'
import { useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { CardList, MobileCard, WideTable } from '@/components/mobile-cards'
import { WhatsappReminderDialog } from '@/components/whatsapp-dialogs'
import { useCan } from '@/components/shell'
import { isCollectorOnly } from '../kasir/-home'
import { loadHeldByMe, loadReceivables } from '../pelanggan/-api'
import { CollectorHome } from './-collector'
import { Empty, formatDay, formatMomentDay, LoadError, Page, Pending, rupiah } from '../pelanggan/-ui'
import { ListPager } from '@/components/list-pager'
import { pageOf, perPageOf, type PageSearch } from '@/lib/paging'

type Status = 'open' | 'settled' | undefined

// Lakasir ReceivableResource list: member, sale, total, rest, due date, last payment, status.
export const Route = createFileRoute('/piutang/')({
  validateSearch: (s: Record<string, unknown>): { status?: 'open' | 'settled'; q?: string } & PageSearch => ({
    status: s.status === 'open' || s.status === 'settled' ? s.status : undefined,
    // The router JSON-parses search values, so ?q=12 arrives as a number.
    q: s.q == null || s.q === '' ? undefined : String(s.q),
    page: pageOf(s.page),
    perPage: perPageOf(s.perPage),
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => ({ list: await loadReceivables({ data: deps }), held: await loadHeldByMe() }),
  pendingComponent: Pending,
  errorComponent: LoadError,
  component: ReceivablesPage,
})

/** The queue after this step: the next customer, or nothing after the last. */
const next = (q: { ids: string[]; index: number }) => (q.index + 1 < q.ids.length ? { ...q, index: q.index + 1 } : null)

function ReceivablesPage() {
  const { list, held } = Route.useLoaderData()
  // Read all three first: a hook must run on every render.
  const permits = { 'receivables.manage': useCan('receivables.manage'), 'sales.create': useCan('sales.create'), 'reports.view': useCan('reports.view') }
  const collectorOnly = isCollectorOnly((p) => permits[p as keyof typeof permits] ?? false)
  const rows = list.data
  const { status, q } = Route.useSearch()
  const navigate = useNavigate({ from: '/piutang/' })
  const [query, setQuery] = useState(q ?? '')
  const router = useRouter()
  // UMK-1973: one customer's reminder, or the queue of late customers (one chat opens at a time).
  const [reminder, setReminder] = useState<{ ids: string[]; index: number } | null>(null)
  const late = list.summary.overdueMemberIds
  if (collectorOnly) return <CollectorHome rows={rows} held={held} />
  return (
    <Page title="Kasbon pelanggan" crumbs={[{ label: 'Kasbon' }, { label: 'Daftar' }]}>
      {/* Lakasir's StatsReceivable: what members still owe, over the search (any page, any tab). */}
      <Card variant="outlined" padding="medium" className="grid grid-cols-2 gap-x-4 gap-y-3 sm:flex sm:flex-wrap sm:gap-8 sm:p-6">
        <div>
          <p className="text-sm text-default-secondary">Sisa kasbon belum lunas</p>
          <p className="text-xl font-bold text-default-primary sm:text-2xl">{rupiah(list.summary.openRest)}</p>
        </div>
        <div>
          <p className="text-sm text-default-secondary">Belum lunas</p>
          <p className="text-xl font-bold text-default-primary sm:text-2xl">{list.summary.openCount}</p>
        </div>
        {/* Only what collectors still hold: once they have handed it over, the card is gone (a5-11). */}
        {list.summary.heldByCollectors > 0 && (
          <div className="col-span-2 sm:col-span-1">
            <p className="text-sm text-default-secondary">Uang di penagih, belum disetor</p>
            <p className="text-xl font-bold text-default-primary sm:text-2xl">{rupiah(list.summary.heldByCollectors)}</p>
            <p className="text-xs text-default-secondary">Tunai kasbon yang ditagih di luar jam kasir.</p>
          </div>
        )}
      </Card>
      {/* R10-a5-04: on a phone the reminder sits under the list, so the first customer card is in the first screen. */}
      {late.length > 0 && (
        <div className="hidden flex-col gap-2 sm:flex">
          <p className="text-sm text-default-secondary">{late.length} pelanggan terlambat dan punya nomor WhatsApp.</p>
          <ActionRow align="start">
            <Button width="auto" type="outline" color="light" onClick={() => setReminder({ ids: late, index: 0 })}>
              Ingatkan yang terlambat
            </Button>
          </ActionRow>
        </div>
      )}
      <Card variant="outlined" padding="none" className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-default-primary p-4 md:flex-row md:items-center md:justify-between">
          <div className="md:min-w-96">
            <Tabs
              value={status ?? 'all'}
              onValueChange={(v) =>
                void navigate({
                  search: (s) => ({ ...s, status: v === 'all' ? undefined : (v as Status), page: undefined }),
                })
              }
              size="xsmall"
            >
              <TabsList label="Status">
                <TabsTrigger value="all">Semua</TabsTrigger>
                <TabsTrigger value="open">Belum lunas</TabsTrigger>
                <TabsTrigger value="settled">Lunas</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          <form
            className="md:w-72"
            onSubmit={(e) => {
              e.preventDefault()
              void navigate({ search: (s) => ({ ...s, q: query.trim() || undefined, page: undefined }) })
            }}
          >
            <TextField
              aria-label="Cari kasbon"
              placeholder="Cari pelanggan atau no. penjualan"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              size="small"
            />
          </form>
        </div>
        {rows.length === 0 ? (
          <Empty kind={q || status ? 'search' : 'people'} title={q || status ? 'Tidak ada kasbon yang cocok' : 'Belum ada kasbon'}>
            {q || status ? 'Ubah pencarian atau filter status.' : 'Penjualan dengan metode kasbon akan muncul di sini.'}
          </Empty>
        ) : (
          <>
          <CardList label="Kasbon">
            {rows.map((r) => (
              <MobileCard
                key={r.id}
                title={r.memberName}
                subtitle={`Penjualan #${r.saleNumber}`}
                to={{ to: '/piutang/$id', params: { id: r.id } }}
                facts={[
                  { label: 'Sisa', value: rupiah(r.rest) },
                  { label: 'Jatuh tempo', value: formatDay(r.dueDate) },
                ]}
                status={
                  <>
                    {r.rest === 0 ? <Badge color="success">Lunas</Badge> : <Badge color="warning">Belum lunas</Badge>}
                    {r.overdueDays > 0 && <Badge color="danger">Terlambat {r.overdueDays} hari</Badge>}
                  </>
                }
                actions={
                  <ActionRow stacked>
                    {r.rest > 0 && !r.memberDeleted && (
                      <Button type="outline" color="light" width="auto" onClick={() => setReminder({ ids: [r.memberId], index: 0 })}>
                        Kirim pengingat
                      </Button>
                    )}
                    <Button asChild type={r.rest > 0 ? 'primary' : 'outline'} color={r.rest > 0 ? 'primary' : 'light'} width="auto">
                      <Link to="/piutang/$id" params={{ id: r.id }}>
                        {r.rest > 0 ? 'Bayar' : 'Lihat'}
                      </Link>
                    </Button>
                  </ActionRow>
                }
              />
            ))}
          </CardList>
          <WideTable>
          <Table density="comfortable">
            <TableHeader>
              <TableRow>
                <TableHead>Pelanggan</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Sisa</TableHead>
                <TableHead>Jatuh tempo</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Aksi</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link
                      to="/piutang/$id"
                      params={{ id: r.id }}
                      className="font-medium text-brand-primary hover:underline"
                    >
                      {r.memberName}
                    </Link>
                    <div className="text-xs text-default-secondary">Penjualan #{r.saleNumber}</div>
                  </TableCell>
                  <TableCell className="text-right">{rupiah(r.total)}</TableCell>
                  <TableCell className="text-right">{rupiah(r.rest)}</TableCell>
                  <TableCell>
                    {formatDay(r.dueDate)}
                    <div className="text-xs text-default-secondary">
                      Bayar terakhir {r.lastPaymentAt ? formatMomentDay(r.lastPaymentAt) : 'belum ada'}
                    </div>
                    {r.outsideShiftCollected > 0 && (
                      <div className="text-xs text-default-secondary">
                        {rupiah(r.outsideShiftCollected)} dikumpulkan di luar sesi kasir
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {r.rest === 0 ? <Badge color="success">Lunas</Badge> : <Badge color="warning">Belum lunas</Badge>}
                      {r.overdueDays > 0 && <Badge color="danger">Terlambat {r.overdueDays} hari</Badge>}
                    </div>
                    <div className="mt-1 text-xs text-default-secondary">
                      Diingatkan {r.memberLastRemindedAt ? formatMomentDay(r.memberLastRemindedAt) : 'belum'}
                    </div>
                  </TableCell>
                  <TableCell>
                    {/* One column, two real buttons of the same size, stacked with the main one on top: the page's main action stays in view */}
                    <ActionRow align="start" stacked className="w-40">
                      {r.rest > 0 && !r.memberDeleted && (
                        <Button
                          type="outline"
                          color="light"
                          width="auto"
                          onClick={() => setReminder({ ids: [r.memberId], index: 0 })}
                        >
                          Kirim pengingat
                        </Button>
                      )}
                      <Button asChild type={r.rest > 0 ? 'primary' : 'outline'} color={r.rest > 0 ? 'primary' : 'light'} width="auto">
                        <Link to="/piutang/$id" params={{ id: r.id }}>
                          {r.rest > 0 ? 'Bayar' : 'Lihat'}
                        </Link>
                      </Button>
                    </ActionRow>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </WideTable>
          </>
        )}
        {list.total > 0 && (
          <ListPager
            page={list.page}
            perPage={list.perPage}
            total={list.total}
            shown={rows.length}
            noun="kasbon"
            onPage={(n) => void navigate({ search: (s) => ({ ...s, page: n > 1 ? n : undefined }) })}
            onPerPage={(n) => void navigate({ search: (s) => ({ ...s, perPage: n, page: undefined }) })}
          />
        )}
      </Card>
      {late.length > 0 && (
        <div className="flex flex-col gap-2 sm:hidden">
          <p className="text-sm text-default-secondary">{late.length} pelanggan terlambat dan punya nomor WhatsApp.</p>
          <ActionRow align="start">
            <Button width="auto" type="outline" color="light" onClick={() => setReminder({ ids: late, index: 0 })}>
              Ingatkan yang terlambat
            </Button>
          </ActionRow>
        </div>
      )}
      {reminder && (
        <WhatsappReminderDialog
          // A new key per customer: each one loads its own message.
          key={reminder.ids[reminder.index]}
          memberId={reminder.ids[reminder.index]}
          step={reminder.ids.length > 1 ? { index: reminder.index + 1, total: reminder.ids.length } : undefined}
          onClose={() => setReminder(null)}
          onDone={() => {
            void router.invalidate()
            setReminder(next(reminder))
          }}
          onSkip={reminder.ids.length > 1 ? () => setReminder(next(reminder)) : undefined}
        />
      )}
    </Page>
  )
}
