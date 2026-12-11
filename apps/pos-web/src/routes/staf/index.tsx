import { Alert, Badge, Button, Icon, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TextField } from '@umkmall/ui/primitives'
import { Link, createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { notifySuccess } from '@/lib/feedback'
import { useConfirm } from '@/components/confirm'
import { ActionRow } from '@/components/action-row'
import { CardList, MobileCard, WideTable } from '@/components/mobile-cards'
import { Empty, Page, PageError, PageLoading, Panel, dateTime } from '@/components/page'
import { deleteStaff, loadStaffPage } from './-api'
import { StaffSummary } from '../ringkasan/-panels'
import { useLocalPager } from '@/components/list-pager'

export const Route = createFileRoute('/staf/')({
  // F9-01: `baru` names the staff member just added, for the "pair a phone next" note.
  validateSearch: (s: Record<string, unknown>): { baru?: string } =>
    typeof s.baru === 'string' && s.baru.trim() ? { baru: s.baru.trim().slice(0, 100) } : {},
  loader: () => loadStaffPage(),
  pendingComponent: PageLoading,
  errorComponent: PageError,
  component: StaffPage,
})

/** Lakasir's user list: search, name/roles/status columns, Ubah and Hapus per row. */
function StaffPage() {
  const { staff } = Route.useLoaderData()
  const added = Route.useSearch().baru
  const router = useRouter()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const [q, setQ] = useState('')
  const found = staff.filter((s) => s.name.toLowerCase().includes(q.trim().toLowerCase()))
  const { shown, pager } = useLocalPager(found, 'staf', q.trim())

  const remove = (id: string, name: string) =>
    confirm.ask(
      `Hapus ${name}?`,
      async () => {
        const r = await deleteStaff({ data: id })
        if (!r.ok) return r
        notifySuccess('Staf dihapus')
        await router.invalidate()
      },
      { body: 'Staf yang dihapus tidak bisa masuk lagi dan sesi kasirnya berakhir.', action: 'menghapus staf' },
    )

  return (
    <Page
      title="Staf"
      crumbs={[{ label: 'Staf', to: '/staf' }, { label: 'Daftar' }]}
      actions={
        <Button asChild type="primary" color="primary" size="small" width="auto">
          <Link to="/staf/baru">Tambah staf</Link>
        </Button>
      }
    >
      {added && (
        <Alert variant="success">
          <div className="flex flex-col gap-3">
            <p>
              <b>{added}</b> sudah ditambahkan. Berikutnya, pasang HP kasir supaya {added} bisa masuk dengan PIN di HP itu.
            </p>
            <ActionRow>
              <Button type="outline" color="light" size="small" width="auto" onClick={() => void navigate({ to: '/staf', search: {} })}>
                Nanti saja
              </Button>
              <Button asChild type="primary" color="primary" size="small" width="auto">
                <Link to="/staf/perangkat">Pasang HP kasir</Link>
              </Button>
            </ActionRow>
          </div>
        </Alert>
      )}
      <StaffSummary />
      <Panel>
        <div className="flex justify-end border-b border-border-light p-4">
          <div className="w-full md:w-72">
            <TextField
              aria-label="Cari staf"
              size="xsmall"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari"
              leadingAdornment={<Icon name="search" className="size-4 text-default-secondary" aria-hidden />}
            />
          </div>
        </div>
        {found.length === 0 ? (
          q ? (
            <Empty kind="search" title="Staf tidak ditemukan">Coba kata kunci lain.</Empty>
          ) : (
            <Empty kind="people"
              title="Belum ada staf"
              action={
                <Button asChild type="primary" color="primary" size="small" width="auto">
                  <Link to="/staf/baru">Tambah staf</Link>
                </Button>
              }
            >
              Tambahkan kasir pertama. Kasir masuk dengan PIN di perangkat yang terhubung.
            </Empty>
          )
        ) : (
          <>
          <CardList label="Staf">
            {shown.map((s) => (
              <MobileCard
                key={s.id}
                title={s.name}
                subtitle={`Dibuat ${dateTime(s.createdAt)}`}
                facts={[{ label: 'Peran', value: s.roles.map((r) => r.name).join(', ') || 'Tanpa peran' }]}
                status={
                  <Badge color={s.active ? 'success' : 'light'}>
                    {s.active ? 'Aktif' : 'Nonaktif'}
                  </Badge>
                }
                actions={
                  <ActionRow stacked>
                    <Button type="outline" color="danger" width="auto" onClick={() => remove(s.id, s.name)}>
                      Hapus
                    </Button>
                    <Button type="outline" color="primary" width="auto" onClick={() => void navigate({ to: '/staf/$id', params: { id: s.id } })}>
                      Ubah
                    </Button>
                  </ActionRow>
                }
              />
            ))}
          </CardList>
          <WideTable>
          <Table density="comfortable" containerClassName="border-0" className="whitespace-nowrap">
            <TableHeader>
              <TableRow>
                <TableHead>Nama</TableHead>
                <TableHead>Peran</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Dibuat</TableHead>
                <TableHead>
                  <span className="sr-only">Aksi</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  <TableCell>{s.roles.map((r) => r.name).join(', ') || 'Tanpa peran'}</TableCell>
                  <TableCell>
                    <Badge color={s.active ? 'success' : 'light'}>
                      {s.active ? 'Aktif' : 'Nonaktif'}
                    </Badge>
                  </TableCell>
                  <TableCell>{dateTime(s.createdAt)}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button
                        type="text"
                        color="primary"
                        size="small"
                        width="auto"
                        onClick={() => void navigate({ to: '/staf/$id', params: { id: s.id } })}
                      >
                        <Icon name="pen" className="size-4" aria-hidden /> Ubah
                      </Button>
                      <Button type="text" color="danger" size="small" width="auto" onClick={() => remove(s.id, s.name)}>
                        <Icon name="trash" className="size-4" aria-hidden /> Hapus
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </WideTable>
          </>
        )}
        {pager}
      </Panel>
      {confirm.dialog}
    </Page>
  )
}
