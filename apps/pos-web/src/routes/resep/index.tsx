import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Badge, BarChart, Button, Card, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TextField } from '@umkmall/ui'
import { useEffect, useState } from 'react'
import { ListPager } from '@/components/list-pager'
import { pageOf, perPageOf, type PageSearch } from '@/lib/paging'
import { Empty, LoadError, Page, Pending, rupiah } from '@/components/pos-page'
import { loadRecipes } from './-api'
import { FLAG_TEXT, flagsOf, type RecipeSummary } from './-recipe'

// UMK-2125, design 43: every recipe with its cost per portion, and the way to a new one.
export const Route = createFileRoute('/resep/')({
  validateSearch: (s: Record<string, unknown>): PageSearch & { q?: string } => ({
    q: s.q == null || s.q === '' ? undefined : String(s.q).slice(0, 60),
    page: pageOf(s.page),
    perPage: perPageOf(s.perPage),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadRecipes({ data: deps }),
  component: RecipesPage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

const clip = (s: string) => (s.length > 44 ? `${s.slice(0, 43)}…` : s)

function Flags({ r }: { r: RecipeSummary }) {
  const flags = flagsOf(r)
  if (!flags.length) return <span className="text-default-secondary">Lengkap</span>
  return (
    <span className="flex flex-wrap gap-1">
      {flags.map((f) => (
        <Badge key={f} color={f === 'deleted' ? 'danger' : 'warning'}>
          {FLAG_TEXT[f]}
        </Badge>
      ))}
    </span>
  )
}

function RecipesPage() {
  const list = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const go = useNavigate({ from: '/resep/' })
  const [q, setQ] = useState(search.q ?? '')
  // pos-api searches after a short pause; a new search starts at page 1.
  useEffect(() => {
    const typed = q.trim()
    if (typed === (search.q ?? '')) return
    const t = setTimeout(() => void go({ search: (x) => ({ ...x, q: typed || undefined, page: undefined }), replace: true }), 350)
    return () => clearTimeout(t)
  }, [q, search.q, go])
  const shown = list.data
  const any = list.storeTotal > 0
  const open = (id: string) => navigate({ to: '/resep/$id', params: { id } })
  const newButton = (
    <Button width="auto" asChild>
      <Link to="/resep/baru">Resep baru</Link>
    </Button>
  )
  // Compared on one scale: the cost per portion against the "HPP lengkap" (labour included), costliest first.
  const top = list.top

  return (
    <Page crumbs={[{ label: 'Resep', to: '/resep' }, { label: 'Daftar' }]} title="Resep" actions={newButton}>
      {any && (
        <BarChart
          boxed
          title="Biaya per porsi"
          description="Biaya bahan dan modal lengkap (dengan upah) per porsi, resep termahal di atas."
          unit="rupiah"
          orientation="horizontal"
          categories={top.map((r) => clip(r.product.name))}
          series={[
            { label: 'Biaya bahan', values: top.map((r) => r.costPerPortion) },
            { label: 'Modal 1 porsi', values: top.map((r) => r.fullCostPerPortion) },
          ]}
        />
      )}
      <Card variant="outlined" padding="none">
        {any && (
          <div className="flex justify-end p-4">
            <div className="w-full sm:w-72">
              <TextField aria-label="Cari resep" type="search" size="small" placeholder="Cari nama produk…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
        )}
        {list.total === 0 ? (
          <Empty kind={!any ? 'box' : 'search'}
            title={!any ? 'Belum ada resep' : `Tidak ada resep bernama "${search.q ?? ''}"`}
            hint={!any ? 'Buat resep untuk tahu biaya satu porsi dari harga bahan terakhir.' : 'Cek ejaan atau coba kata lain.'}
            action={!any ? newButton : undefined}
          />
        ) : (
          <>
            <div className="hidden md:block">
              <Table density="comfortable">
                <TableHeader>
                  <TableRow>
                    <TableHead>Produk</TableHead>
                    <TableHead className="text-right">Hasil</TableHead>
                    <TableHead className="text-right">Biaya per porsi</TableHead>
                    <TableHead className="text-right">Modal 1 porsi</TableHead>
                    <TableHead>Keadaan</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((r) => (
                    <TableRow key={r.id} className="cursor-pointer" onClick={() => open(r.id)}>
                      <TableCell className="font-medium">
                        <Link to="/resep/$id" params={{ id: r.id }} className="hover:underline">
                          {r.product.name}
                        </Link>
                      </TableCell>
                      <TableCell className="text-right">
                        {r.yieldQty} {r.yieldUnit}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">{rupiah(r.costPerPortion)}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">{rupiah(r.fullCostPerPortion)}</TableCell>
                      <TableCell>
                        <Flags r={r} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <ul className="divide-y divide-default-secondary md:hidden">
              {shown.map((r) => (
                <li key={r.id}>
                  <Link to="/resep/$id" params={{ id: r.id }} className="flex flex-col gap-1 px-4 py-3">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="font-medium text-default-primary">{r.product.name}</span>
                      <span className="font-semibold whitespace-nowrap">{rupiah(r.costPerPortion)}</span>
                    </span>
                    <span className="text-sm text-default-secondary">
                      Jadi {r.yieldQty} {r.yieldUnit} · Modal 1 porsi {rupiah(r.fullCostPerPortion)}
                    </span>
                    <Flags r={r} />
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
        <ListPager
          page={list.page}
          perPage={list.perPage}
          total={list.total}
          shown={shown.length}
          noun="resep"
          onPage={(n) => void go({ search: (x) => ({ ...x, page: n > 1 ? n : undefined }) })}
          onPerPage={(n) => void go({ search: (x) => ({ ...x, perPage: n, page: undefined }) })}
        />
      </Card>
    </Page>
  )
}
