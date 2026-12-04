import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { loadVouchers, type Voucher } from '../pelanggan/-api'
import { pageOf, perPageOf, type PageSearch } from '@/lib/paging'
import { parseRupiah } from '../pelanggan/-form'
import { formatDay, LoadError, Pending, ResourcePage, rupiah } from '../pelanggan/-ui'
import { VouchersSummary } from '../ringkasan/-panels'
import { isUnlimitedKuota, storeDay, UNLIMITED_KUOTA } from './-defaults'

// Lakasir VoucherResource: percentage or flat, minimum purchase, quota, date range (inclusive, WIB).
export const Route = createFileRoute('/voucher/')({
  validateSearch: (s: Record<string, unknown>): PageSearch => ({ page: pageOf(s.page), perPage: perPageOf(s.perPage) }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadVouchers({ data: deps }),
  pendingComponent: Pending,
  errorComponent: LoadError,
  component: VouchersPage,
})

function VouchersPage() {
  const list = Route.useLoaderData()
  const navigate = useNavigate({ from: '/voucher/' })
  return (
    <ResourcePage<Voucher>
      title="Voucher"
      summary={<VouchersSummary />}
      crumbs={[{ label: 'Voucher' }, { label: 'Daftar' }]}
      singular="voucher"
      resource="vouchers"
      rows={list.data}
      paging={{
        page: list.page,
        perPage: list.perPage,
        total: list.total,
        onPage: (n) => void navigate({ search: (s) => ({ ...s, page: n > 1 ? n : undefined }) }),
        onPerPage: (n) => void navigate({ search: (s) => ({ ...s, perPage: n, page: undefined }) }),
      }}
      emptyHint="Buat voucher potongan persen atau nominal untuk dipakai di kasir."
      columns={[
        { label: 'Nama', cell: (v) => v.name },
        { label: 'Kode', cell: (v) => <span className="font-mono">{v.code}</span> },
        {
          label: 'Potongan',
          cell: (v) => (v.type === 'percentage' ? `${v.nominal}%` : rupiah(v.nominal)),
          right: true,
        },
        { label: 'Min. belanja', cell: (v) => rupiah(v.minimalBuying), right: true },
        { label: 'Kuota', cell: (v) => (isUnlimitedKuota(v.kuota) ? 'Tanpa batas' : v.kuota.toLocaleString('id-ID')), right: true },
        { label: 'Mulai', cell: (v) => formatDay(v.startDate) },
        { label: 'Berakhir', cell: (v) => formatDay(v.expired) },
      ]}
      fields={[
        { name: 'name', label: 'Nama', max: 120 },
        { name: 'code', label: 'Kode', placeholder: 'Contoh: HEMAT10', max: 40, noSpaces: true },
        {
          name: 'type',
          label: 'Jenis',
          options: [
            { value: 'percentage', label: 'Persen' },
            { value: 'flat', label: 'Nominal (Rp)' },
          ],
        },
        {
          name: 'nominal',
          label: 'Potongan (persen atau rupiah)',
          type: 'number',
          check: (v, all) => {
            const n = parseRupiah(v)
            if (n <= 0) return 'Harus lebih dari 0'
            if (all.type === 'percentage' && n > 100) return 'Persen antara 1 dan 100'
          },
        },
        { name: 'minimalBuying', label: 'Minimal belanja (Rp)', type: 'number', optional: true, hint: 'Kosongkan kalau tanpa minimal.' },
        {
          name: 'kuota',
          label: 'Kuota',
          type: 'number',
          optional: true,
          blankAs: UNLIMITED_KUOTA,
          shownAs: (v) => (isUnlimitedKuota(Number(v)) ? '' : String(v)),
          placeholder: 'Tanpa batas',
          hint: 'Kosong berarti tanpa batas.',
        },
        { name: 'startDate', label: 'Mulai', type: 'date', initial: storeDay(0) },
        {
          name: 'expired',
          label: 'Berakhir',
          type: 'date',
          initial: storeDay(30),
          hint: 'Hari terakhir berlaku.',
          check: (v, all) =>
            all.startDate && v < all.startDate
              ? 'Tanggal berakhir harus sama dengan atau setelah tanggal mulai'
              : undefined,
        },
      ]}
    />
  )
}
