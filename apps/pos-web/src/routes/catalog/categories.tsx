import {
  Alert,
  Button,
  Dialog,
  Icon,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TextField,
} from '@umkmall/ui/primitives'
import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { useEffect, useState, type FormEvent } from 'react'
import { pageOf, perPageOf, type PageSearch } from '@/lib/paging'
import { useConfirm } from '@/components/confirm'
import { useCan } from '@/components/shell'
import { Empty, Page, PageError, PageLoading, Panel } from '@/components/page'
import { notifySuccess, showError } from '@/lib/feedback'
import { GENERIC_ERROR, placeErrors } from '@/lib/refusal'
import { required } from '@/lib/validate'
import { deleteCategory, loadCategoryPage, saveCategory, type Category } from './-api'
import { ActionRow } from '@/components/action-row'
import { CategoriesSummary } from '../ringkasan/-panels'
import { ListPager } from '@/components/list-pager'

export const Route = createFileRoute('/catalog/categories')({
  // The page and the search live in the address (design 71): reload and Kembali keep them.
  validateSearch: (s: Record<string, unknown>): { q?: string } & PageSearch => ({
    q: s.q == null || s.q === '' ? undefined : String(s.q),
    page: pageOf(s.page),
    perPage: perPageOf(s.perPage),
  }),
  loaderDeps: ({ search }) => search,
  // One page from pos-api, searched there (design 71).
  loader: ({ deps }) => loadCategoryPage({ data: deps }),
  pendingComponent: PageLoading,
  errorComponent: PageError,
  component: CategoriesPage,
})

/** Lakasir's category list: search, name column, Ubah/Hapus per row; create and edit take one field, in a modal. */
function CategoriesPage() {
  const list = Route.useLoaderData()
  const router = useRouter()
  const confirm = useConfirm()
  const canEdit = useCan('catalog.manage')
  const search = Route.useSearch()
  const navigate = useNavigate({ from: '/catalog/categories' })
  const [q, setQ] = useState(search.q ?? '')
  // The typed search goes to the address after a short pause, back to page 1.
  useEffect(() => {
    const typed = q.trim()
    if (typed === (search.q ?? '')) return
    const t = setTimeout(() => void navigate({ search: (s) => ({ ...s, q: typed || undefined, page: undefined }), replace: true }), 300)
    return () => clearTimeout(t)
  }, [q, search.q, navigate])
  const [editing, setEditing] = useState<Category | 'new' | null>(null)
  const shown = list.data
  const pager = (
    <ListPager
      page={list.page}
      perPage={list.perPage}
      total={list.total}
      shown={shown.length}
      noun="kategori"
      onPage={(n) => void navigate({ search: (s) => ({ ...s, page: n > 1 ? n : undefined }) })}
      onPerPage={(n) => void navigate({ search: (s) => ({ ...s, perPage: n, page: undefined }) })}
    />
  )

  const remove = (c: Category) =>
    confirm.ask(`Hapus kategori ${c.name}?`, async () => {
      const r = await deleteCategory({ data: c.id })
      if (r.error) return r
      notifySuccess(`Kategori ${c.name} dihapus`)
      await router.invalidate()
    }, { action: 'menghapus kategori' })

  return (
    <Page
      title="Kategori"
      crumbs={[{ label: 'Kategori', to: '/catalog/categories' }, { label: 'Daftar' }]}
      actions={
        canEdit && (
          <Button type="primary" color="primary" size="small" width="auto" onClick={() => setEditing('new')}>
            Tambah kategori
          </Button>
        )
      }
    >
      <CategoriesSummary />
      <Panel>
        <div className="flex justify-end border-b border-border-light p-4">
          <div className="w-full sm:w-72">
            <TextField
              aria-label="Cari kategori"
              size="xsmall"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari"
              leadingAdornment={<Icon name="search" className="size-4 text-default-secondary" aria-hidden />}
            />
          </div>
        </div>
        {list.total === 0 ? (
          search.q ? (
            <Empty kind="search" title="Kategori tidak ditemukan">Coba kata kunci lain.</Empty>
          ) : (
            <Empty kind="box"
              title="Belum ada kategori"
              action={
                <Button type="primary" color="primary" size="small" width="auto" onClick={() => setEditing('new')}>
                  Tambah kategori
                </Button>
              }
            >
              Tambahkan kategori pertama, misalnya “Minuman” atau “Makanan”.
            </Empty>
          )
        ) : (
          <Table density="comfortable" containerClassName="border-0" className="whitespace-nowrap">
            <TableHeader>
              <TableRow>
                <TableHead>Nama</TableHead>
                <TableHead>
                  <span className="sr-only">Aksi</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.name}</TableCell>
                  <TableCell>
                    {canEdit && (
                      <div className="flex justify-end gap-1">
                        <Button type="text" color="primary" size="small" width="auto" onClick={() => setEditing(c)}>
                          <Icon name="pen" className="size-4" aria-hidden /> Ubah
                        </Button>
                        <Button type="text" color="danger" size="small" width="auto" onClick={() => remove(c)}>
                          <Icon name="trash" className="size-4" aria-hidden /> Hapus
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {pager}
      </Panel>
      <CategoryDialog
        key={editing === null ? 'closed' : editing === 'new' ? 'new' : editing.id}
        editing={editing}
        onClose={() => setEditing(null)}
      />
      {confirm.dialog}
    </Page>
  )
}

function CategoryDialog({ editing, onClose }: { editing: Category | 'new' | null; onClose: () => void }) {
  const router = useRouter()
  const existing = editing && editing !== 'new' ? editing : undefined
  const [name, setName] = useState(existing?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [nameError, setNameError] = useState<string>()

  async function submit(e: FormEvent, again = false) {
    e.preventDefault()
    if (busy) return
    setError(undefined)
    const missing = required(name, 'Nama kategori wajib diisi')
    setNameError(missing)
    if (missing) return
    setBusy(true)
    const r: { error?: string; errors?: Record<string, string>; status?: number } = await saveCategory({
      data: { id: existing?.id, name: name.trim() },
    }).catch(() => ({ error: GENERIC_ERROR, status: 0 }))
    setBusy(false)
    if (r.error) {
      const placed = placeErrors({ error: r.error, errors: r.errors }, ['name'])
      setNameError(placed.byField.name)
      setError(placed.formError)
      return showError(r, existing ? 'menyimpan kategori' : 'membuat kategori')
    }
    notifySuccess(existing ? `Kategori ${name.trim()} disimpan` : `Kategori ${name.trim()} dibuat`)
    await router.invalidate()
    if (again) setName('')
    else onClose()
  }

  return (
    <Dialog
      open={editing !== null}
      onOpenChange={(open) => !open && !busy && onClose()}
      title={existing ? 'Ubah kategori' : 'Tambah kategori'}
      size="small"
      centered
      showCloseButton
    >
      <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-4 px-6 pt-2 pb-6">
        <TextField
          label="Nama"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setNameError(undefined)
          }}
          placeholder="Contoh: Minuman"
          maxLength={120}
          autoFocus
          required
          error={nameError}
        />
        {error && <Alert variant="danger">{error}</Alert>}
        <ActionRow>
          <Button type="outline" color="light" size="small" width="auto" disabled={busy} onClick={onClose}>
            Batal
          </Button>
          {!existing && (
            <Button
              type="outline"
              color="primary"
              size="small"
              width="auto"
              disabled={busy}
              onClick={(e) => void submit(e as unknown as FormEvent, true)}
            >
              Simpan & buat lagi
            </Button>
          )}
          <Button htmlType="submit" type="primary" color="primary" size="small" width="auto" isLoading={busy}>
            Simpan
          </Button>
        </ActionRow>
      </form>
    </Dialog>
  )
}
