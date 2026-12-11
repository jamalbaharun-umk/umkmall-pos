import { Badge, Button, Icon, Menu, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@lapak/ui/primitives'
import { Card, Tabs, TabsContent, TabsList, TabsTrigger } from '@lapak/ui/compositions'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'
import { REASON } from '../-stock-reasons'
import { notifySuccess } from '@/lib/feedback'
import { useConfirm } from '@/components/confirm'
import { useCan } from '@/components/shell'
import { Empty, Page, PageError, PageLoading, Panel, dateTime, rupiah } from '@/components/page'
import { deleteProduct, getProductDetail } from '../../-api'
import { ListPager } from '@/components/list-pager'
import { pageOf, perPageOf, PER_PAGE, slicePage, type PageSearch } from '@/lib/paging'
import { TYPE_LABEL } from '../-form'
import { profitText } from '../-helpers'
import { EXPIRY_SOON_DAYS, expiryText, formatDay } from '@/lib/expiry'
import { comboLabel } from '../-variants'
import { READY, storefrontLabel } from '../-storefront'
import type { Product } from '../../-api'
import { WriteOffDialog } from './-write-off-dialog'
import { MenuOptionsPanel } from './-menu-options-panel'
import { PaketPanel } from './-paket-panel'

export const Route = createFileRoute('/catalog/products/$id/')({
  validateSearch: (s: Record<string, unknown>): PageSearch => ({ page: pageOf(s.page), perPage: perPageOf(s.perPage) }),
  loaderDeps: ({ search }) => search,
  loader: ({ params, deps }) => getProductDetail({ data: { id: params.id, ...deps } }),
  pendingComponent: PageLoading,
  errorComponent: PageError,
  component: ViewProduct,
})

const SOURCE: Record<string, string> = { opening: 'Stok awal', purchase: 'Pembelian', adjustment: 'Penyesuaian', production: 'Hasil produksi' }

/** Lakasir's product view: status + actions, stat cards, the detail grid, then history tabs. */
function ViewProduct() {
  const { product, stock, movements, recipeId } = Route.useLoaderData()
  const navigate = useNavigate()
  const go = useNavigate({ from: '/catalog/products/$id/' })
  // Batches with stock left are few and come whole: paged here.
  const [batchPage, setBatchPage] = useState(1)
  const [batchPerPage, setBatchPerPage] = useState(PER_PAGE)
  const batches = slicePage(stock.batches, batchPage, batchPerPage)
  const showCost = stock.batches.some((b) => b.unitCost !== undefined)
  const confirm = useConfirm()
  const canEdit = useCan('catalog.manage')
  const [writingOff, setWritingOff] = useState(false)
  const canWriteOff = stock.tracked && (stock.onHand ?? 0) > 0

  const remove = () =>
    confirm.ask(`Hapus ${product.name}?`, async () => {
      const r = await deleteProduct({ data: product.id })
      if (r.error) return r
      notifySuccess(`${product.name} dihapus`)
      await navigate({ to: '/catalog/products' })
    }, { body: 'Produk tidak tampil lagi di kasir. Riwayat penjualannya tetap tersimpan.', action: 'menghapus produk' })

  return (
    <Page
      title={
        <span className="flex flex-wrap items-center gap-3">
          {product.name}
          <Badge color={product.isActive ? 'success' : 'light'}>
            {product.isActive ? 'Aktif' : 'Nonaktif'}
          </Badge>
          {/* g70-10: the Etalase state beside Aktif, for whoever can change it. */}
          {canEdit && storefrontLabel(product) === READY && <Badge color="success">{READY}</Badge>}
        </span>
      }
      crumbs={[{ label: 'Produk', to: '/catalog/products' }, { label: product.name }, { label: 'Lihat' }]}
      actions={
        canEdit && (
          <>
            <Menu
              label="Aksi lain"
              side="bottom"
              align="end"
              trigger={
                <Button type="outline" color="light" width="auto">
                  Aksi lain
                </Button>
              }
              items={[
                // a6-07: damaged, expired, lost or used goods leave the stock here, not through a full stock count.
                ...(canWriteOff
                  ? [{ id: 'kurangi', label: 'Kurangi stok', icon: <Icon name="minus" className="size-4" />, onSelect: () => setWritingOff(true) }]
                  : []),
                { id: 'hapus', label: 'Hapus', danger: true, icon: <Icon name="trash" className="size-4" />, onSelect: remove },
              ]}
            />
            {recipeId && (
              <>
                <Button asChild type="outline" color="primary" width="auto">
                  <Link to="/resep/$id" params={{ id: recipeId }}>
                    Resep
                  </Link>
                </Button>
                <Button asChild type="outline" color="primary" width="auto">
                  <Link to="/produksi/baru" search={{ recipeId }}>
                    Produksi
                  </Link>
                </Button>
              </>
            )}
            <Button asChild type="primary" color="primary" width="auto">
              <Link to="/catalog/products/$id/ubah" params={{ id: product.id }}>
                Ubah
              </Link>
            </Button>
          </>
        )
      }
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Stok">
          {stock.tracked ? (
            <>
              {stock.onHand} <span className="text-base font-medium">{product.unit}</span>
            </>
          ) : (
            <span className="text-base font-medium text-default-secondary">Tidak memakai stok</span>
          )}
        </Stat>
        <Stat label="Harga jual">{rupiah(product.sellingPrice)}</Stat>
        {product.costPrice !== undefined && (
          <>
            <Stat label="Harga modal">{rupiah(product.costPrice)}</Stat>
            <Stat label="Laba per item">{profitText(product.sellingPrice, product.costPrice, rupiah)}</Stat>
          </>
        )}
      </div>

      {product.type !== 'ingredient' && product.type !== 'bundle' && <VariantPanel product={product} canEdit={canEdit} />}
      {product.type === 'bundle' ? (
        <PaketPanel product={product} canEdit={canEdit} />
      ) : (
        product.type !== 'ingredient' && <MenuOptionsPanel product={product} canEdit={canEdit} />
      )}

      <Panel className="grid gap-x-8 gap-y-5 p-6 md:grid-cols-2">
        <Detail label="Gambar" wide>
          {product.images?.length ? (
            <ul className="flex flex-wrap gap-3">
              {product.images.map((img) => (
                <li key={img.id}>
                  <img
                    src={`/catalog/products/${product.id}/gambar/${img.id}`}
                    alt={product.name}
                    className="size-24 rounded-lg border border-border-light object-cover"
                  />
                </li>
              ))}
            </ul>
          ) : (
            'Belum ada foto'
          )}
        </Detail>
        <Detail label="Nama">{product.name}</Detail>
        <Detail label="Kategori">{product.category.name}</Detail>
        <Detail label="SKU">{product.sku}</Detail>
        <Detail label="Barcode">{product.barcodes.join(', ') || 'Belum ada'}</Detail>
        <Detail label="Jenis">{TYPE_LABEL[product.type]}</Detail>
        <Detail label="Satuan">{product.unit}</Detail>
        <Detail label="Satuan lain">
          {product.units.length
            ? product.units.map((u) => `${u.name}: isi ${u.unitQty}, ${rupiah(u.price)}`).join('; ')
            : 'Tidak ada'}
        </Detail>
        <Detail label="Harga grosir">
          {product.priceTiers.length
            ? product.priceTiers.map((t) => `mulai ${t.minQty} ${product.unit}: ${rupiah(t.price)}`).join('; ')
            : 'Tidak ada'}
        </Detail>
      </Panel>

      <Tabs defaultValue="riwayat">
        <TabsList label="Riwayat produk">
          <TabsTrigger value="riwayat">Riwayat stok</TabsTrigger>
          <TabsTrigger value="batch">Batch stok</TabsTrigger>
        </TabsList>
        <TabsContent value="riwayat">
          <Panel className="mt-4">
            {movements.total === 0 ? (
              <Empty kind="receipt" title="Belum ada perubahan stok">Stok berubah lewat stok awal, pembelian, penjualan, hitung stok atau Kurangi stok.</Empty>
            ) : (
              <Table density="comfortable" className="whitespace-nowrap">
                <TableHeader>
                  <TableRow>
                    <TableHead>Waktu</TableHead>
                    <TableHead>Keterangan</TableHead>
                    <TableHead className="text-right">Perubahan</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {movements.data.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell>{dateTime(m.createdAt)}</TableCell>
                      <TableCell>
                        {REASON[m.reason] ?? m.reason}
                        {m.detail && <span className="text-default-secondary"> · {m.detail}</span>}
                      </TableCell>
                      <TableCell className={`text-right tabular-nums ${m.delta < 0 ? 'text-default-error' : 'text-default-success'}`}>
                        {m.delta > 0 ? `+${m.delta}` : m.delta}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            <ListPager
              page={movements.page}
              perPage={movements.perPage}
              total={movements.total}
              shown={movements.data.length}
              noun="perubahan stok"
              onPage={(n) => void go({ search: (x) => ({ ...x, page: n > 1 ? n : undefined }), resetScroll: false })}
              onPerPage={(n) => void go({ search: (x) => ({ ...x, perPage: n, page: undefined }), resetScroll: false })}
            />
          </Panel>
        </TabsContent>
        <TabsContent value="batch">
          <Panel className="mt-4">
            {stock.batches.length === 0 ? (
              <Empty kind="box" title="Tidak ada batch berisi stok" />
            ) : (
              <Table density="comfortable" className="whitespace-nowrap">
                <TableHeader>
                  <TableRow>
                    <TableHead>Diterima</TableHead>
                    <TableHead>Asal</TableHead>
                    <TableHead className="text-right">Sisa / awal</TableHead>
                    {showCost && <TableHead className="text-right">Modal per item</TableHead>}
                    <TableHead>Kedaluwarsa</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {batches.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell>{dateTime(b.receivedAt)}</TableCell>
                      <TableCell>{SOURCE[b.source] ?? b.source}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {b.qtyRemaining} / {b.qtyInitial}
                      </TableCell>
                      {showCost && (
                        <TableCell className="text-right tabular-nums">{rupiah(b.unitCost ?? 0)}</TableCell>
                      )}
                      <TableCell>
                        {b.expiresAt === null ? (
                          <span className="text-default-secondary">Tidak dicatat</span>
                        ) : (
                          <span className="flex items-center gap-2">
                            {formatDay(b.expiresAt)}
                            {b.daysLeft !== null && b.daysLeft <= EXPIRY_SOON_DAYS && (
                              <Badge color={b.daysLeft < 0 ? 'danger' : 'warning'}>
                                {expiryText(b.daysLeft)}
                              </Badge>
                            )}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            <ListPager
              page={batchPage}
              perPage={batchPerPage}
              total={stock.batches.length}
              shown={batches.length}
              noun="batch"
              onPage={setBatchPage}
              onPerPage={(n) => {
                setBatchPerPage(n)
                setBatchPage(1)
              }}
            />
          </Panel>
        </TabsContent>
      </Tabs>
      {confirm.dialog}
      {canWriteOff && (
        <WriteOffDialog
          open={writingOff}
          onClose={() => setWritingOff(false)}
          productId={product.id}
          productName={product.name}
          unit={product.unit}
          onHand={stock.onHand ?? 0}
        />
      )}
    </Page>
  )
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Card variant="outlined" padding="medium" className="bg-default-primary">
      <p className="text-sm text-default-secondary">{label}</p>
      <p className="mt-2 text-2xl font-bold text-default-primary tabular-nums">{children}</p>
    </Card>
  )
}

function Detail({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? 'md:col-span-2' : undefined}>
      <p className="text-sm font-medium text-default-primary">{label}</p>
      <div className="mt-1 text-sm text-default-secondary">{children}</div>
    </div>
  )
}

/** UMK-2163 design 65: a variant links to its siblings; a plain product offers to be sold in sizes or colours. */
function VariantPanel({ product, canEdit }: { product: Product; canEdit: boolean }) {
  if (product.variantGroupId)
    return (
      <Panel className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <p>
          Varian <b>{comboLabel(product.variantSize, product.variantColor)}</b> dari {product.variantGroupName}
        </p>
        <Button asChild type="outline" color="primary" width="auto">
          <Link to="/catalog/products/varian/$groupId" params={{ groupId: product.variantGroupId }}>
            Lihat semua varian
          </Link>
        </Button>
      </Panel>
    )
  if (!canEdit) return null
  return (
    <Panel>
      <Empty kind="box"
        title="Belum ada varian"
        action={
          <Button asChild type="outline" color="primary" size="small" width="auto">
            <Link
              to="/catalog/products/varian"
              search={{ name: product.name, categoryId: product.categoryId, price: product.sellingPrice.toLocaleString('id-ID') }}
            >
              Tambah varian
            </Link>
          </Button>
        }
      >
        Produk ini dijual tanpa ukuran atau warna. Tambah varian bila ada pilihan: tiap ukuran dan warna jadi produk
        sendiri dengan stoknya, dan produk ini tetap ada sampai Anda menonaktifkannya.
      </Empty>
    </Panel>
  )
}
