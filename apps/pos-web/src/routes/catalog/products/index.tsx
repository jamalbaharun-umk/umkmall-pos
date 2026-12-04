import { CardList, MobileCard, WideTable } from '@/components/mobile-cards'
import {
  Alert,
  Badge,
  Button,
  Chip,
  Icon,
  Menu,
  Pagination,
  SegmentedControl,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TextField,
  } from '@umkmall/ui/primitives'
import { Link, createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { useEffect, useState, type FormEvent } from 'react'
import { notifySuccess } from '@/lib/feedback'
import { useConfirm } from '@/components/confirm'
import { ActionRow } from '@/components/action-row'
import { SCROLL_ROW } from '@/lib/scroll-row'
import { ScrollCue } from '@/components/scroll-cue'
import { useCan } from '@/components/shell'
import { Empty, Page, PageError, PageLoading, Panel, rupiah } from '@/components/page'
import { deleteProduct, listCategories, listProducts, PAGE_SIZES, PER_PAGE, type ProductSearch } from '../-api'
import { TYPE_LABEL } from './-form'
import { profitText } from './-helpers'
import { filterLabel, stockState } from '../../kasir/-stock'
import { ProductsSummary } from '../../ringkasan/-panels'
import { NOT_LIVE_TEXT, READY, storefrontLabel } from './-storefront'
import { StorefrontSelect } from './-storefront-select'

export const Route = createFileRoute('/catalog/products/')({
  validateSearch: (s: Record<string, unknown>): ProductSearch => ({
    // The router JSON-parses search values, so a barcode like ?q=899123 arrives as a number.
    q: s.q == null || s.q === '' ? undefined : String(s.q),
    categoryId: typeof s.categoryId === 'string' && s.categoryId ? s.categoryId : undefined,
    stock: s.stock === 'low' || s.stock === 'out' || s.stock === 'expiring' ? s.stock : undefined,
    cost: s.cost === 'missing' ? 'missing' : undefined,
    storefront: s.storefront === 'ready' ? 'ready' : undefined,
    sort: s.sort === 'name' || s.sort === 'stock' || s.sort === 'price' ? s.sort : undefined,
    perPage: PAGE_SIZES.includes(Number(s.perPage) as (typeof PAGE_SIZES)[number]) && Number(s.perPage) !== PER_PAGE ? Number(s.perPage) : undefined,
    page: Number(s.page) >= 1 ? Math.floor(Number(s.page)) : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [page, categories] = await Promise.all([listProducts({ data: deps }), listCategories()])
    return { page, categories }
  },
  pendingComponent: PageLoading,
  errorComponent: PageError,
  component: ProductsPage,
})

const SEARCH_DEBOUNCE_MS = 300
// a6-04: the order the owner wants to work through the list in.
const SORTS = [
  { value: '', label: 'Terbaru' },
  { value: 'name', label: 'Nama A-Z' },
  { value: 'stock', label: 'Stok paling sedikit' },
  { value: 'price', label: 'Harga termurah' },
]

/** Lakasir's product table: search (name, SKU, barcode) and filters above, the product columns, row actions, pages. */
function ProductsPage() {
  const { page, categories } = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const router = useRouter()
  const confirm = useConfirm()
  const canEdit = useCan('catalog.manage')
  const [q, setQ] = useState(search.q ?? '')
  // V3-13 (design 70): "Pilih beberapa" swaps the list for check boxes and the bulk Etalase actions.
  const [selecting, setSelecting] = useState(false)
  const pages = Math.max(1, Math.ceil(page.total / page.perPage))
  const filtered = Boolean(search.q || search.categoryId || search.stock || search.cost || search.storefront)
  const first = (page.page - 1) * page.perPage + 1
  // pos-api omits cost for actors who may not see margins; their table has no cost or profit columns.
  const showCost = page.data.some((p) => p.costPrice !== undefined)

  // Filter while typing (it used to wait for Enter): the list follows the box after a short pause.
  useEffect(() => {
    const next = q.trim()
    if (next === (search.q ?? '')) return
    const t = setTimeout(
      () => void navigate({ search: (s) => ({ ...s, q: next || undefined, page: undefined }), replace: true }),
      SEARCH_DEBOUNCE_MS,
    )
    return () => clearTimeout(t)
  }, [q, search.q, navigate])

  function submit(e: FormEvent) {
    e.preventDefault()
    void navigate({ search: (s) => ({ ...s, q: q.trim() || undefined, page: undefined }) })
  }

  const remove = (id: string, name: string) =>
    confirm.ask(`Hapus ${name}?`, async () => {
      const r = await deleteProduct({ data: id })
      if (r.error) return r
      notifySuccess(`${name} dihapus`)
      await router.invalidate()
    }, { body: 'Produk tidak tampil lagi di kasir. Riwayat penjualannya tetap tersimpan.', action: 'menghapus produk' })

  return (
    <Page
      title="Produk"
      crumbs={[{ label: 'Produk', to: '/catalog/products' }, { label: 'Daftar' }]}
      actions={
        canEdit && (
          <ActionRow>
            {/* UMK-2129: many products at once from a CSV. */}
            <Button asChild type="outline" color="primary" size="small" width="auto">
              <Link to="/catalog/products/impor">Impor CSV</Link>
            </Button>
            {/* UMK-2163: one product in sizes and colours, each combination its own stock. */}
            <Button asChild type="outline" color="primary" size="small" width="auto">
              <Link to="/catalog/products/varian">Produk varian</Link>
            </Button>
            <Button asChild type="primary" color="primary" size="small" width="auto">
              <Link to="/catalog/products/baru">Tambah produk</Link>
            </Button>
          </ActionRow>
        )
      }
    >
      {/* Final persona round: the list and its search come first (the search sat ~1.150 px down on a phone, under the
          charts); the summary follows the list. */}
      <Panel>
        {/* Search, order and category on one row; the stock filters under them, so none is cut off. */}
        {/* R6-01: the row follows the card's own width (a container query), not the screen's: on an 800 px tablet the
            sidebar leaves the card ~500 px, too narrow for the search beside both selects. */}
        <div className="@container flex flex-col gap-3 border-b border-border-light p-4">
          <div className="flex flex-col gap-3 @3xl:flex-row @3xl:items-center">
            <form onSubmit={submit} role="search" className="@3xl:min-w-0 @3xl:flex-1">
              <TextField
                aria-label="Cari produk"
                size="xsmall"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Cari (SKU, nama, barcode)"
                leadingAdornment={<Icon name="search" className="size-4 text-default-secondary" aria-hidden />}
              />
            </form>
            <div className="@3xl:w-48 @3xl:shrink-0">
              <Select
                aria-label="Urutkan"
                size="small"
                options={SORTS}
                value={search.sort ?? ''}
                onValueChange={(v) =>
                  void navigate({
                    search: (s) => ({ ...s, sort: v === 'name' || v === 'stock' || v === 'price' ? v : undefined, page: undefined }),
                  })
                }
              />
            </div>
            <div className="@3xl:w-56 @3xl:shrink-0">
              <Select
                aria-label="Filter kategori"
                size="small"
                options={[{ value: '', label: 'Semua kategori' }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
                value={search.categoryId ?? ''}
                onValueChange={(v) =>
                  void navigate({ search: (s) => ({ ...s, categoryId: v || undefined, page: undefined }) })
                }
              />
            </div>
          </div>
          <div className="flex flex-col items-start gap-3 @3xl:flex-row @3xl:flex-wrap @3xl:items-center">
            <ScrollCue className="max-w-full">
            <SegmentedControl
              aria-label="Filter stok"
              className={SCROLL_ROW}
              options={[
                { value: 'all', label: 'Semua' },
                { value: 'low', label: filterLabel('Menipis', page.stockCounts.low) },
                { value: 'out', label: filterLabel('Habis', page.stockCounts.out) },
                // a6-06: shown once something is about to expire (or the filter is on).
                ...((page.stockCounts.expiring ?? 0) > 0 || search.stock === 'expiring'
                  ? [{ value: 'expiring', label: filterLabel('Segera kedaluwarsa', page.stockCounts.expiring ?? 0) }]
                  : []),
              ]}
              value={search.stock ?? 'all'}
              onChange={(v) =>
                void navigate({
                  search: (s) => ({ ...s, stock: v === 'low' || v === 'out' || v === 'expiring' ? v : undefined, page: undefined }),
                })
              }
            />
            </ScrollCue>
            {page.costMissingCount !== undefined && (page.costMissingCount > 0 || search.cost) && (
              // UMK-2130: products sold without a cost make profit look complete when it is not.
              <Chip
                size="medium"
                state={search.cost ? 'active' : 'default'}
                aria-pressed={Boolean(search.cost)}
                onClick={() =>
                  void navigate({ search: (s) => ({ ...s, cost: s.cost ? undefined : 'missing', page: undefined }) })
                }
              >
                {filterLabel('Modal belum diisi', page.costMissingCount)}
              </Chip>
            )}
            {canEdit && (
              <Chip
                size="medium"
                state={search.storefront ? 'active' : 'default'}
                aria-pressed={Boolean(search.storefront)}
                onClick={() =>
                  void navigate({ search: (s) => ({ ...s, storefront: s.storefront ? undefined : 'ready', page: undefined }) })
                }
              >
                {READY}
              </Chip>
            )}
            {canEdit && page.data.length > 0 && !selecting && (
              <Button type="outline" color="primary" size="small" width="auto" className="min-h-11" onClick={() => setSelecting(true)}>
                Pilih beberapa
              </Button>
            )}
          </div>
          {canEdit && (
            <Alert variant="info" size="small">
              {NOT_LIVE_TEXT}
            </Alert>
          )}
        </div>

        {selecting && page.data.length > 0 ? (
          <StorefrontSelect products={page.data} onDone={() => setSelecting(false)} />
        ) : page.data.length === 0 ? (
          search.storefront && !search.q && !search.categoryId && !search.stock && !search.cost ? (
            <Empty
              title="Belum ada produk siap tampil"
              action={
                <Button
                  type="outline"
                  color="primary"
                  size="small"
                  width="auto"
                  onClick={() => {
                    setSelecting(true)
                    void navigate({ search: (s) => ({ ...s, storefront: undefined, page: undefined }) })
                  }}
                >
                  Pilih produk
                </Button>
              }
            >
              Pilih produk yang boleh dilihat pembeli di Etalase UMKMall.
            </Empty>
          ) : filtered ? (
            <Empty title="Produk tidak ditemukan">Coba kata kunci atau kategori lain.</Empty>
          ) : (
            <Empty
              title="Belum ada produk"
              action={
                <Button asChild type="primary" color="primary" size="small" width="auto">
                  <Link to={categories.length ? '/catalog/products/baru' : '/catalog/categories'}>
                    {categories.length ? 'Tambah produk' : 'Buat kategori dulu'}
                  </Link>
                </Button>
              }
            >
              Tambahkan produk pertama Anda, misalnya “Es Teh Manis”.
            </Empty>
          )
        ) : (
          <>
          <CardList label="Produk">
            {page.data.map((p) => (
              <MobileCard
                key={p.id}
                title={p.name}
                subtitle={`${p.category.name} · ${p.sku}`}
                to={{ to: '/catalog/products/$id', params: { id: p.id } }}
                facts={[
                  { label: 'Harga jual', value: rupiah(p.sellingPrice) },
                  { label: 'Stok', value: <StockCell stock={p.stock} threshold={p.lowStockThreshold} /> },
                ]}
                status={
                  <>
                    {!p.isActive && <Badge color="light">Nonaktif</Badge>}
                    {canEdit && storefrontLabel(p) === READY && <Badge color="success">{READY}</Badge>}
                    {showCost && p.costPrice === 0 && <Badge color="warning">Modal belum diisi</Badge>}
                  </>
                }
              />
            ))}
          </CardList>
          <WideTable>
          <Table density="comfortable" containerClassName="border-0" className="whitespace-nowrap">
            <TableHeader>
              <TableRow>
                <TableHead>Kategori</TableHead>
                <TableHead>Nama dan SKU</TableHead>
                <TableHead className="text-right">Stok</TableHead>
                {showCost && <TableHead className="text-right">Harga modal</TableHead>}
                <TableHead className="text-right">Harga jual</TableHead>
                {showCost && <TableHead className="text-right">Laba</TableHead>}
                {canEdit && <TableHead>Etalase</TableHead>}
                <TableHead>
                  <span className="sr-only">Aksi</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.data.map((p) => (
                <TableRow
                  key={p.id}
                  className="cursor-pointer"
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest('a,button,[role=menu]')) return
                    void navigate({ to: '/catalog/products/$id', params: { id: p.id } })
                  }}
                >
                  <TableCell>{p.category.name}</TableCell>
                  {/* g70c: a long name wraps inside its cell instead of pushing the table past 1280 (the table is nowrap). */}
                  <TableCell className="min-w-44 whitespace-normal">
                    {/* g70-05: Jenis, Satuan, SKU and Status fold into this cell so Etalase fits at 1280 without a
                        sideways scroll; only "Nonaktif" is said, as on the phone card. */}
                    <span className="flex flex-wrap items-center gap-2">
                      <Link to="/catalog/products/$id" params={{ id: p.id }} className="font-medium hover:text-default-brand">
                        {p.name}
                      </Link>
                      {/* "Tanpa stok" is said once, in the Stok column (g70 polish). */}
                      {p.type !== 'product' && p.type !== 'non_stock' && <Badge color="light">{TYPE_LABEL[p.type]}</Badge>}
                      {!p.isActive && <Badge color="light">Nonaktif</Badge>}
                    </span>
                    <span className="block text-xs text-default-secondary">{p.sku}</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    <StockCell stock={p.stock} threshold={p.lowStockThreshold} unit={p.unit} />
                  </TableCell>
                  {showCost && (
                    <TableCell className="text-right tabular-nums">
                      {p.costPrice === 0 ? (
                        <Badge color="warning">
                          Modal belum diisi
                        </Badge>
                      ) : (
                        rupiah(p.costPrice ?? 0)
                      )}
                    </TableCell>
                  )}
                  <TableCell className="text-right tabular-nums">{rupiah(p.sellingPrice)}</TableCell>
                  {showCost && (
                    <TableCell className="text-right tabular-nums">{profitText(p.sellingPrice, p.costPrice, rupiah)}</TableCell>
                  )}
                  {canEdit && (
                    <TableCell>
                      <Badge color={storefrontLabel(p) === READY ? 'success' : 'light'}>{storefrontLabel(p)}</Badge>
                    </TableCell>
                  )}
                  <TableCell className="text-right">
                    <Menu
                      label={`Aksi ${p.name}`}
                      align="end"
                      trigger={
                        <Button type="text" color="light" size="small" iconOnly aria-label={`Aksi ${p.name}`}>
                          <Icon name="ellipsis-vertical" className="size-4" aria-hidden />
                        </Button>
                      }
                      items={[
                        {
                          id: 'lihat',
                          label: 'Lihat',
                          icon: <Icon name="eye" className="size-4" />,
                          onSelect: () => void navigate({ to: '/catalog/products/$id', params: { id: p.id } }),
                        },
                        ...(canEdit
                          ? [
                              {
                                id: 'ubah',
                                label: 'Ubah',
                                icon: <Icon name="pen" className="size-4" />,
                                onSelect: () =>
                                  void navigate({ to: '/catalog/products/$id/ubah', params: { id: p.id } }),
                              },
                              {
                                id: 'hapus',
                                label: 'Hapus',
                                danger: true,
                                icon: <Icon name="trash" className="size-4" />,
                                onSelect: () => remove(p.id, p.name),
                              },
                            ]
                          : []),
                      ]}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </WideTable>
          </>
        )}

        {page.total > 0 && (
          <div className="flex flex-col items-center gap-3 border-t border-border-light p-4 sm:flex-row sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-default-secondary">
                Menampilkan {first}–{Math.min(first + page.data.length - 1, page.total)} dari {page.total} produk
              </span>
              <div className="w-44">
                <Select
                  aria-label="Baris per halaman"
                  size="small"
                  options={PAGE_SIZES.map((n) => ({ value: String(n), label: `${n} / halaman` }))}
                  value={String(page.perPage)}
                  onValueChange={(v) =>
                    void navigate({ search: (s) => ({ ...s, perPage: Number(v) === PER_PAGE ? undefined : Number(v), page: undefined }) })
                  }
                />
              </div>
            </div>
            {pages > 1 && (
              <Pagination
                page={page.page}
                pageCount={pages}
                size="small"
                onPageChange={(n) => void navigate({ search: (s) => ({ ...s, page: n > 1 ? n : undefined }) })}
              />
            )}
          </div>
        )}
      </Panel>
      <ProductsSummary />
      {confirm.dialog}
    </Page>
  )
}

function StockCell({ stock, threshold, unit }: { stock: number | null | undefined; threshold: number; unit?: string }) {
  const qty = unit ? `${stock} ${unit}` : String(stock)
  const state = stockState(stock, threshold)
  if (state === 'out')
    return (
      <Badge color="danger">
        Habis
      </Badge>
    )
  // L6-02: the word, not the colour alone.
  if (state === 'low')
    return (
      <Badge color="warning">
        {qty} · menipis
      </Badge>
    )
  return <>{state === 'enough' ? qty : 'Tanpa stok'}</>
}
