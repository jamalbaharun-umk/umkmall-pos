import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Badge, Card, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@umkmall/ui'
import { CardList, MobileCard, WideTable } from '@/components/mobile-cards'
import { Empty, formatDate, LoadError, Page, Pending, rupiah } from '@/components/pos-page'
import { ListFooter } from '../../pelanggan/-ui'
import { loadShifts } from '../-shift-api'
import { shiftCashier } from '../-shift-helpers'
import { useSolo } from '@/components/shell'
import { showCashier } from '@/lib/solo'

const PER_PAGE = 20

// Shift history: opening cash, cash sales, cash in/out and the count difference per shift. A cashier sees their own
// shifts, `reports.view` the store's (pos-api scopes the list).
export const Route = createFileRoute('/kasir/shift/')({
  validateSearch: (s: Record<string, unknown>): { page?: number } => ({
    page: Number(s.page) > 1 ? Math.floor(Number(s.page)) : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadShifts({ data: deps.page ?? 1 }),
  component: ShiftsPage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

function ShiftsPage() {
  const { data, total } = Route.useLoaderData()
  const { page = 1 } = Route.useSearch()
  const navigate = useNavigate({ from: '/kasir/shift/' })
  const withCashier = showCashier(useSolo(), data.map(shiftCashier))
  return (
    <Page title="Riwayat kasir" crumbs={[{ label: 'Kasir', to: '/kasir' }, { label: 'Riwayat kasir' }]}>
      <Card variant="outlined" padding="none" className="overflow-hidden">
        {data.length === 0 ? (
          <Empty title="Belum ada sesi kasir" hint="Sesi kasir muncul di sini setelah dibuka dari layar Kasir." />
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
                <TableHead>Uang kurang/lebih</TableHead>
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
          <ListFooter
            page={page}
            perPage={PER_PAGE}
            total={total}
            shown={data.length}
            noun="shift"
            onPage={(n) => void navigate({ search: { page: n > 1 ? n : undefined } })}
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
