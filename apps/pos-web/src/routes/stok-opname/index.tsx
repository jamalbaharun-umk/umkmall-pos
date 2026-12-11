import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import {
  Button,
  Card,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TextField,
} from '@umkmall/ui'
import { Empty, formatDate, LoadError, Page, Pending } from '@/components/pos-page'
import { useCan } from '@/components/shell'
import { loadOpnames, type OpnameSearch } from '../pembelian/-api'
import { StatusBadge } from '../pembelian/-ui'
import { ListPager } from '@/components/list-pager'
import { pageOf, perPageOf } from '@/lib/paging'
import { StockOpnameSummary } from '../ringkasan/-panels'

// Lakasir's Stock Opnames list: date, note, status, with status and date filters.
const DAY = /^\d{4}-\d{2}-\d{2}$/

// Filters and page live in the address and are applied by pos-api (design 71).
export const Route = createFileRoute('/stok-opname/')({
  validateSearch: (s: Record<string, unknown>): OpnameSearch => ({
    status: s.status === 'draft' || s.status === 'approved' ? s.status : undefined,
    from: typeof s.from === 'string' && DAY.test(s.from) ? s.from : undefined,
    to: typeof s.to === 'string' && DAY.test(s.to) ? s.to : undefined,
    page: pageOf(s.page),
    perPage: perPageOf(s.perPage),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadOpnames({ data: deps }),
  component: OpnamesPage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

const ALL = 'semua'
const STATUSES = [
  { value: ALL, label: 'Semua' },
  { value: 'draft', label: 'Belum disetujui' },
  { value: 'approved', label: 'Disetujui' },
]

function OpnamesPage() {
  const canManage = useCan('purchasing.manage')
  const list = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const go = useNavigate({ from: '/stok-opname/' })
  const status = search.status ?? ALL
  const from = search.from ?? ''
  const to = search.to ?? ''
  // A filter change starts again at page 1 and keeps the page size.
  const filter = (next: Partial<OpnameSearch>) => void go({ search: (s) => ({ ...s, ...next, page: undefined }) })
  const setStatus = (v: string) => filter({ status: v === 'draft' || v === 'approved' ? v : undefined })
  const setFrom = (v: string) => filter({ from: v || undefined })
  const setTo = (v: string) => filter({ to: v || undefined })
  const filtered = !!(search.status || search.from || search.to)
  const shown = list.data
  const open = (id: string) => void navigate({ to: '/stok-opname/$id', params: { id } })

  return (
    <Page
      crumbs={[{ label: 'Hitung stok', to: '/stok-opname' }, { label: 'Daftar' }]}
      title="Hitung stok"
      actions={
        canManage && (
          <Button width="auto" asChild>
            <Link to="/stok-opname/baru">Hitung stok baru</Link>
          </Button>
        )
      }
    >
      {/* a6-09: "opname" is not a word every owner knows. */}
      <p className="-mt-3 text-default-secondary">Cocokkan jumlah barang di rak dengan stok di aplikasi.</p>
      <StockOpnameSummary />
      <Card variant="outlined" padding="none">
        <div className="flex flex-wrap items-end gap-3 p-4">
          <div className="w-44">
            <Select label="Status" size="small" options={STATUSES} value={status} onValueChange={setStatus} />
          </div>
          <div className="w-44">
            <TextField
              label="Dari tanggal"
              type="date"
              size="small"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div className="w-44">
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
        {list.total === 0 ? (
          <Empty kind={!filtered ? 'box' : 'search'}
            title={!filtered ? 'Belum ada hitung stok' : 'Tidak ada hitungan yang cocok'}
            hint={!filtered ? 'Hitung stok fisik di toko, lalu samakan dengan stok di sistem.' : 'Ubah filter.'}
          />
        ) : (
          <Table density="comfortable">
            <TableHeader>
              <TableRow>
                <TableHead>Tanggal</TableHead>
                <TableHead>Catatan</TableHead>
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
                  <TableCell className="font-medium">{formatDate(o.createdAt)}</TableCell>
                  <TableCell className="max-w-md truncate">{o.note ?? 'Tanpa catatan'}</TableCell>
                  <TableCell>
                    <StatusBadge status={o.status} count />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <ListPager
          page={list.page}
          perPage={list.perPage}
          total={list.total}
          shown={shown.length}
          noun="hitungan"
          onPage={(n) => void go({ search: (s) => ({ ...s, page: n > 1 ? n : undefined }) })}
          onPerPage={(n) => void go({ search: (s) => ({ ...s, perPage: n, page: undefined }) })}
        />
      </Card>
    </Page>
  )
}
