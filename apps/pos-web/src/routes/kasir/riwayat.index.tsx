import { createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  Badge,
  Button,
  Card,
  Chip,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Text,
  TextField,
} from '@umkmall/ui'
import { useState } from 'react'
import { CardList, MobileCard, WideTable } from '@/components/mobile-cards'
import { SALE_STATE_TONE, saleState, saleStateLabel } from '@/lib/sale-status'
import { Empty, formatDate, LoadError, Page, Pending, rupiah } from '@/components/pos-page'
import { loadHistory } from './-api'
import { hasRounding } from './-money'
import { HISTORY_DEFAULT_DAYS, historyRange, storeDay } from './-helpers'
import { SalesHistorySummary } from '../ringkasan/-panels'
import { useIsOwner, useSolo } from '@/components/shell'
import { showCashier } from '@/lib/solo'
import { ListPager } from '@/components/list-pager'
import { pageOf, perPageOf, type PageSearch } from '@/lib/paging'

const DAY = /^\d{4}-\d{2}-\d{2}$/
type Search = PageSearch & { from?: string; to?: string; q?: string }

// shortcut: store days are WIB (+07:00) until stores keep a timezone setting (U5 reports adds one).
const startOf = (day: string) => `${day}T00:00:00+07:00`
const endOf = (day: string) => new Date(new Date(startOf(day)).getTime() + 86_400_000).toISOString()


// Lakasir's Selling Histories: overview cards, then the table (code, cashier, date, totals, cost) with a date filter.
export const Route = createFileRoute('/kasir/riwayat/')({
  validateSearch: (s: Record<string, unknown>): Search => ({
    page: pageOf(s.page),
    perPage: perPageOf(s.perPage),
    from: typeof s.from === 'string' && DAY.test(s.from) ? s.from : undefined,
    to: typeof s.to === 'string' && DAY.test(s.to) ? s.to : undefined,
    q: typeof s.q === 'string' && s.q.trim() ? s.q.trim().slice(0, 60) : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => {
    // No date chosen: the last 30 store days (historyRange), so the summary never adds up every receipt.
    const range = historyRange(deps)
    return loadHistory({
      data: {
        page: deps.page ?? 1,
        perPage: deps.perPage,
        from: range.from && startOf(range.from),
        to: range.to && endOf(range.to),
        q: deps.q,
      },
    })
  },
  component: HistoryPage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

function HistoryPage() {
  const { data, total, summary, page, perPage } = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: '/kasir/riwayat/' })
  const range = historyRange(search)
  const [from, setFrom] = useState(range.from ?? '')
  const [to, setTo] = useState(range.to ?? '')
  const [rangeError, setRangeError] = useState<string>()
  const [q, setQ] = useState(search.q ?? '')
  // a2-12: one tap for the two days a cashier looks back at most.
  const today = storeDay(0)
  const yesterday = storeDay(1)
  const pickDay = (day: string) => {
    setFrom(day)
    setTo(day)
    setRangeError(undefined)
    void navigate({ search: (x) => ({ ...x, page: undefined, from: day, to: day }) })
  }
  const lastDays = () => {
    const d = historyRange({})
    setFrom(d.from ?? '')
    setTo(d.to ?? '')
    setQ('')
    setRangeError(undefined)
    void navigate({ search: (x) => ({ perPage: x.perPage }) })
  }
  const showCost = data.some((s) => s.costTotal !== undefined)
  const withCashier = showCashier(useSolo(), data.map((s) => s.cashier))
  const filtered = !!(search.from || search.to || search.q)
  const period = range.isDefault
    ? `${HISTORY_DEFAULT_DAYS} hari terakhir`
    : search.from || search.to
      ? 'periode ini'
      : 'semua waktu'

  return (
    <Page
      crumbs={[{ label: 'Riwayat penjualan', to: '/kasir/riwayat' }, { label: 'Daftar' }]}
      title="Riwayat penjualan"
    >
      <SalesHistorySummary />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Stat label={`Pendapatan (${period})`} value={rupiah(summary.revenue)} />
        <Stat label={`Jumlah penjualan (${period})`} value={String(summary.count)} />
        <Stat label={`Diskon & voucher (${period})`} value={rupiah(summary.discount + summary.voucherDiscount)} />
      </div>
      {hasRounding(summary) && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Stat label={`Pembulatan (${period})`} value={rupiah(summary.rounding)} />
        </div>
      )}
      <Card padding="none" variant="outlined">
        <form
          className="flex flex-wrap items-end gap-3 p-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            if (from && to && to < from) return setRangeError('Harus sama atau setelah tanggal awal')
            setRangeError(undefined)
            void navigate({
              search: (x) => ({ ...x, page: undefined, from: from || undefined, to: to || undefined, q: q.trim() || undefined }),
            })
          }}
        >
          <div className="w-full sm:w-72">
            <TextField
              label="Cari"
              type="search"
              size="small"
              placeholder="Nomor struk atau nama pelanggan"
              value={q}
              maxLength={60}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <div className="flex w-full flex-wrap gap-2" role="group" aria-label="Tanggal cepat">
            <Chip className="min-h-11" state={range.isDefault ? 'active' : 'default'} onClick={lastDays}>
              {HISTORY_DEFAULT_DAYS} hari terakhir
            </Chip>
            <Chip className="min-h-11" state={search.from === today && search.to === today ? 'active' : 'default'} onClick={() => pickDay(today)}>
              Hari ini
            </Chip>
            <Chip
              className="min-h-11"
              state={search.from === yesterday && search.to === yesterday ? 'active' : 'default'}
              onClick={() => pickDay(yesterday)}
            >
              Kemarin
            </Chip>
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
              error={rangeError}
            />
          </div>
          <Button width="auto" htmlType="submit" size="small" className="min-h-11">
            Terapkan
          </Button>
          {filtered && (
            <Button
              width="auto"
              size="small"
              type="text"
              onClick={lastDays}
            >
              Atur ulang
            </Button>
          )}
        </form>
        {total === 0 ? (
          <Empty kind={filtered ? 'search' : 'receipt'}
            title={
              filtered
                ? search.q
                  ? 'Tidak ada penjualan yang cocok'
                  : 'Tidak ada penjualan di periode ini'
                : `Belum ada penjualan dalam ${HISTORY_DEFAULT_DAYS} hari terakhir`
            }
            hint={
              filtered
                ? search.q
                  ? 'Periksa nomor struk atau nama pelanggan, atau atur ulang.'
                  : 'Ubah tanggal filter.'
                : 'Penjualan lama tetap tersimpan. Pilih tanggal awal untuk melihatnya.'
            }
          />
        ) : (
          <>
            <CardList label="Riwayat penjualan">
              {data.map((s) => (
                <MobileCard
                  key={s.id}
                  title={`#${s.number}`}
                  subtitle={[formatDate(s.paidAt ?? s.createdAt), s.memberName, withCashier ? s.cashier : null].filter(Boolean).join(' · ')}
                  to={{ to: '/kasir/riwayat/$id', params: { id: s.id } }}
                  facts={[
                    { label: 'Total akhir', value: rupiah(s.total) },
                    { label: 'Metode', value: s.methodName ?? 'Belum dipilih' },
                  ]}
                  status={<StateBadge row={s} />}
                />
              ))}
            </CardList>
            <WideTable>
            <Table density="comfortable">
              <TableHeader>
                <TableRow>
                  <TableHead>Kode</TableHead>
                  {withCashier && <TableHead>Kasir</TableHead>}
                  <TableHead>Tanggal bayar</TableHead>
                  <TableHead>Metode</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Total akhir</TableHead>
                  <TableHead className="text-right">Subtotal</TableHead>
                  <TableHead className="text-right">Diskon</TableHead>
                  <TableHead className="text-right">Voucher</TableHead>
                  <TableHead className="text-right">Pajak</TableHead>
                  <TableHead className="text-right">Pembulatan</TableHead>
                  {showCost && <TableHead className="text-right">Total modal</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((s) => (
                  <TableRow
                    key={s.id}
                    tabIndex={0}
                    className="cursor-pointer"
                    onClick={() =>
                      void navigate({
                        to: '/kasir/riwayat/$id',
                        params: { id: s.id },
                      })
                    }
                    onKeyDown={(e) =>
                      e.key === 'Enter' &&
                      void navigate({
                        to: '/kasir/riwayat/$id',
                        params: { id: s.id },
                      })
                    }
                  >
                    <TableCell className="font-medium">#{s.number}</TableCell>
                    {withCashier && <TableCell>{s.cashier}</TableCell>}
                    <TableCell>{formatDate(s.paidAt ?? s.createdAt)}</TableCell>
                    <TableCell>{s.methodName ?? 'Belum dipilih'}</TableCell>
                    <TableCell>
                      <StateBadge row={s} />
                    </TableCell>
                    <TableCell className="text-right">{rupiah(s.total)}</TableCell>
                    <TableCell className="text-right">{rupiah(s.subtotal)}</TableCell>
                    <TableCell className="text-right">{rupiah(s.discount)}</TableCell>
                    <TableCell className="text-right">{rupiah(s.voucherDiscount)}</TableCell>
                    <TableCell className="text-right">{rupiah(s.tax)}</TableCell>
                    <TableCell className="text-right">{rupiah(s.rounding)}</TableCell>
                    {showCost && <TableCell className="text-right">{rupiah(s.costTotal ?? 0)}</TableCell>}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </WideTable>
            <ListPager
              page={page}
              perPage={perPage}
              total={total}
              shown={data.length}
              noun="penjualan"
              onPage={(n) => void navigate({ search: (s) => ({ ...s, page: n > 1 ? n : undefined }) })}
              onPerPage={(n) => void navigate({ search: (s) => ({ ...s, perPage: n, page: undefined }) })}
            />
          </>
        )}
      </Card>
    </Page>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card variant="outlined" padding="medium">
      <p className="text-sm text-default-secondary">{label}</p>
      {/* F2-03: a long amount wraps instead of being cut on a tablet. */}
      <Text variant="h4" weight="bold" className="break-all tabular-nums">
        {value}
      </Text>
    </Card>
  )
}

/** The one status word of a sale (always text, with a colour as a second cue). */
function StateBadge({ row }: { row: { status?: string; refundStatus?: 'pending' | 'succeeded' | 'failed' | null } }) {
  const state = saleState(row)
  const owner = useIsOwner()
  return <Badge color={SALE_STATE_TONE[state] === 'neutral' ? 'light' : SALE_STATE_TONE[state]}>{saleStateLabel(state, owner)}</Badge>
}
