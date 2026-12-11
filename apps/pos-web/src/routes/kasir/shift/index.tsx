import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Badge, Card, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@umkmall/ui'
import { CardList, MobileCard, WideTable } from '@/components/mobile-cards'
import { Empty, formatDate, LoadError, Page, Pending, rupiah } from '@/components/pos-page'
import { ListPager } from '@/components/list-pager'
import { pageOf, perPageOf, type PageSearch } from '@/lib/paging'
import { loadShifts } from '../-shift-api'
import { shiftCashier } from '../-shift-helpers'
import { useSolo } from '@/components/shell'
import { showCashier } from '@/lib/solo'

// Shift history: opening cash, cash sales, cash in/out and the count difference per shift. A cashier sees their own
// shifts, `reports.view` the store's (pos-api scopes the list).
export const Route = createFileRoute('/kasir/shift/')({
  validateSearch: (s: Record<string, unknown>): PageSearch => ({ page: pageOf(s.page), perPage: perPageOf(s.perPage) }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadShifts({ data: deps }),
  component: ShiftsPage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

function ShiftsPage() {
  const { data, total, page, perPage } = Route.useLoaderData()
  const navigate = useNavigate({ from: '/kasir/shift/' })
  const withCashier = showCashier(useSolo(), data.map(shiftCashier))
  return (
    <Page title="Riwayat kasir" crumbs={[{ label: 'Kasir', to: '/kasir' }, { label: 'Riwayat kasir' }]}>
      <Card variant="outlined" padding="none" className="overflow-hidden">
        {total === 0 ? (
          <Empty kind="receipt" title="Belum ada sesi kasir" hint="Sesi kasir muncul di sini setelah dibuka dari layar Kasir." />
        ) : (
          <>
          <CardList label="Riwayat kasir">
            {data.map((s) => (
              <MobileCard
                key={s.id}
                title={formatDate(s.openedAt)}
                subtitle={withCashier ? shiftCashier(s) : undefined}
                to={{ to: '/kasir/shift/$id', params: { id: s.id } }}
                facts={[
                  { label: 'Harusnya ada', value: s.expectedCash === null ? 'Belum dihitung' : rupiah(s.expectedCash) },
                  { label: 'Uang di laci', value: s.countedCash === null ? 'Belum dihitung' : rupiah(s.countedCash) },
                ]}
                status={<DifferenceBadge s={s} />}
              />
            ))}
          </CardList>
          <WideTable>
          <Table density="comfortable">
            <TableHeader>
              <TableRow>
                <TableHead>Dibuka</TableHead>
                {withCashier && <TableHead>Kasir</TableHead>}
                <TableHead className="text-right">Uang awal</TableHead>
                <TableHead className="text-right">Kas masuk</TableHead>
                <TableHead className="text-right">Kas keluar</TableHead>
                <TableHead className="text-right">Harusnya ada</TableHead>
                <TableHead className="text-right">Uang di laci</TableHead>
                <TableHead>Selisih</TableHead>
                <TableHead>
                  <span className="sr-only">Aksi</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>{formatDate(s.openedAt)}</TableCell>
                  {withCashier && <TableCell>{shiftCashier(s)}</TableCell>}
                  <TableCell className="text-right">{rupiah(s.openingCash)}</TableCell>
                  <TableCell className="text-right">{rupiah(s.cashIn)}</TableCell>
                  <TableCell className="text-right">{rupiah(s.cashOut)}</TableCell>
                  <TableCell className="text-right">{s.expectedCash === null ? 'Belum dihitung' : rupiah(s.expectedCash)}</TableCell>
                  <TableCell className="text-right">{s.countedCash === null ? 'Belum dihitung' : rupiah(s.countedCash)}</TableCell>
                  <TableCell>
                    <DifferenceBadge s={s} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Link
                      to="/kasir/shift/$id"
                      params={{ id: s.id }}
                      className="font-medium text-brand-primary hover:underline"
                    >
                      Lihat
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </WideTable>
          </>
        )}
        {total > 0 && (
          <ListPager
            page={page}
            perPage={perPage}
            total={total}
            shown={data.length}
            noun="sesi kasir"
            onPage={(n) => void navigate({ search: (s) => ({ ...s, page: n > 1 ? n : undefined }) })}
            onPerPage={(n) => void navigate({ search: (s) => ({ ...s, perPage: n, page: undefined }) })}
          />
        )}
      </Card>
    </Page>
  )
}

/** Status and number together, never colour alone. */
function DifferenceBadge({ s }: { s: { closedAt: string | null; difference: number | null } }) {
  if (s.closedAt === null) return <Badge color="success">Masih buka</Badge>
  if (s.difference === 0) return <Badge color="success">Uang pas</Badge>
  return (
    <Badge color="warning">
      {(s.difference ?? 0) < 0 ? 'Uang kurang' : 'Uang lebih'} {rupiah(Math.abs(s.difference ?? 0))}
    </Badge>
  )
}
