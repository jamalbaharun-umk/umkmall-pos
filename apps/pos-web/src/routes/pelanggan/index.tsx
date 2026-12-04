import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { TextField } from '@umkmall/ui'
import { useEffect, useState } from 'react'
import { loadMembers, type Member } from './-api'
import { LoadError, Pending, ResourcePage } from './-ui'
import { rupiah } from '@/components/pos-page'
import { pageOf, perPageOf, type PageSearch } from '@/lib/paging'
import { MembersSummary } from '../ringkasan/-panels'

/** "Jatuh tempo bawaan": the days a new kasbon of this customer is due in (14 unless the owner picks another). */
const DUE_OPTIONS = [7, 14, 30, 60].map((d) => ({ value: String(d), label: `${d} hari` }))
const PRICE_LEVELS = [
  { value: 'false', label: 'Harga biasa' },
  { value: 'true', label: 'Harga grosir terendah, berapa pun jumlahnya' },
]

// Lakasir MemberResource: name, code, phone, address (email and identity fields dropped: minimised PII).
export const Route = createFileRoute('/pelanggan/')({
  validateSearch: (s: Record<string, unknown>): { q?: string } & PageSearch => ({
    // The router JSON-parses search values, so ?q=0812… arrives as a number.
    q: s.q == null || s.q === '' ? undefined : String(s.q),
    page: pageOf(s.page),
    perPage: perPageOf(s.perPage),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadMembers({ data: deps }),
  pendingComponent: Pending,
  errorComponent: LoadError,
  component: MembersPage,
})

function MembersPage() {
  const list = Route.useLoaderData()
  const { q } = Route.useSearch()
  const navigate = useNavigate({ from: '/pelanggan/' })
  const [query, setQuery] = useState(q ?? '')
  // The list follows what is typed after a short pause, so a phone keyboard needs no Enter.
  useEffect(() => {
    const typed = query.trim()
    if (typed === String(q ?? '')) return
    const t = setTimeout(() => void navigate({ search: (s) => ({ ...s, q: typed || undefined, page: undefined }), replace: true }), 350)
    return () => clearTimeout(t)
  }, [query, q, navigate])
  return (
    <ResourcePage<Member>
      title="Pelanggan"
      summary={<MembersSummary />}
      crumbs={[{ label: 'Pelanggan' }, { label: 'Daftar' }]}
      singular="pelanggan"
      resource="members"
      rows={list.data}
      paging={{
        page: list.page,
        perPage: list.perPage,
        total: list.total,
        onPage: (n) => void navigate({ search: (s) => ({ ...s, page: n > 1 ? n : undefined }) }),
        onPerPage: (n) => void navigate({ search: (s) => ({ ...s, perPage: n, page: undefined }) }),
      }}
      emptyHint={
        q ? 'Tidak ada pelanggan yang cocok.' : 'Tambahkan pelanggan untuk mencatat kasbon dan riwayat belanja.'
      }
      toolbar={
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void navigate({ search: (s) => ({ ...s, q: query.trim() || undefined, page: undefined }) })
          }}
        >
          <TextField
            aria-label="Cari pelanggan"
            placeholder="Cari nama, kode atau telepon"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            size="small"
          />
        </form>
      }
      columns={[
        { label: 'Nama', cell: (m) => m.name },
        { label: 'Kode', cell: (m) => m.code },
        { label: 'Telepon', cell: (m) => m.phone ?? 'Belum diisi' },
        { label: 'Alamat', cell: (m) => m.address ?? 'Belum diisi' },
        { label: 'Harga', cell: (m) => (m.wholesale ? 'Grosir' : 'Biasa') },
        { label: 'Batas utang', cell: (m) => (m.creditLimit == null ? 'Tanpa batas' : rupiah(m.creditLimit)), right: true },
      ]}
      fields={[
        { name: 'name', label: 'Nama', max: 120 },
        // The number is the WhatsApp number reminders go to, so it comes second (a5-03).
        { name: 'phone', label: 'Nomor WhatsApp', type: 'phone', optional: true, placeholder: '0812-3456-7890' },
        { name: 'address', label: 'Alamat', optional: true, max: 500 },
        // Design 60 (UMK-2167): past the limit a kasbon needs the owner's PIN; blank means no limit.
        { name: 'creditLimit', label: 'Batas utang', type: 'number', optional: true, blankIsNull: true, placeholder: 'Kosongkan bila tanpa batas' },
        { name: 'defaultDueDays', label: 'Jatuh tempo bawaan', type: 'number', initial: '14', options: DUE_OPTIONS },
        // a6-18: a project or reseller customer pays every product's lowest wholesale price, whatever the quantity.
        { name: 'wholesale', label: 'Harga untuk pelanggan ini', type: 'yesno', initial: 'false', options: PRICE_LEVELS },
        // Made by the store when left empty (PLG001...); it sits last because nobody has to invent one.
        { name: 'code', label: 'Kode pelanggan', optional: true, placeholder: 'Dibuat otomatis, misalnya PLG001', max: 40, noSpaces: true },
      ]}
      deleteRefused={(res, m) =>
        res.code === 'member_has_debt'
          ? { label: 'Lihat utang', go: () => void navigate({ to: '/piutang', search: { q: m.name } }) }
          : undefined
      }
    />
  )
}
