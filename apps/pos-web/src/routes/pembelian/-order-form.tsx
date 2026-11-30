import { MoneyPreview } from '@/components/money-shortcuts'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  Alert,
  Button,
  Card,
  Icon,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Text,
  TextField,
} from '@umkmall/ui'
import { useState, type FormEvent, useRef } from 'react'
import {
  act,
  check,
  compact,
  Empty,
  ErrorText,
  type FieldErrors,
  LoadError,
  Page,
  Pending,
  req,
  rupiah,
} from '@/components/pos-page'
import { clearKeys } from '../../lib/form-checks'
import { useCan } from '@/components/shell'
import { createOrder, type Order, type StockProduct, type Supplier, updateOrder } from './-api'
import { formatMoneyInput, moneyTextError } from '../../lib/money-input'
import { type OrderLine as Line, toInt, toMoney, validateOrder } from './-validate'
import { ActionRow } from '@/components/action-row'
import { ProductPicker } from '@/components/product-picker'
import { RECIPE_STOCK_WARNING, trackRecipeSold } from '@/lib/product-search'

/**
 * The purchase form: create (no `order`) or edit a draft (`order`). Header grid plus a line table, like Lakasir's
 * create purchasing with its stock relation manager on one screen.
 */
export function OrderForm({
  suppliers,
  products,
  productTotal,
  order,
}: {
  suppliers: Supplier[]
  products: StockProduct[]
  productTotal: number
  order?: Order
}) {
  const navigate = useNavigate()
  const [supplierId, setSupplierId] = useState(order?.supplierId ?? suppliers[0]?.id ?? '')
  const [paymentMethod, setPaymentMethod] = useState(order ? (order.paymentMethod ?? '') : 'Tunai')
  const [note, setNote] = useState(order?.note ?? '')
  const [dueDate, setDueDate] = useState(order?.dueDate ?? '')
  const [lines, setLines] = useState<Line[]>(
    order?.lines.map((l) => ({
      productId: l.productId,
      qty: String(l.qty),
      unitCost: String(l.unitCost ?? ''),
      expiresAt: l.expiresAt ?? '',
    })) ?? [{ productId: '', qty: '1', unitCost: '', expiresAt: '' }],
  )
  const [errors, setErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false) // state lags a burst of clicks; the ref does not
  // UMK-2162: products whose recipe deducts its ingredients on sale; a purchase of one is allowed but warned about.
  const [recipeSold, setRecipeSold] = useState(() => new Set(products.filter((p) => p.deductsIngredients).map((p) => p.id)))

  const canManage = useCan('purchasing.manage')
  const title = order ? `Ubah pembelian dari ${order.supplierName}` : 'Pembelian baru'
  const crumbs = [{ label: 'Pembelian', to: '/pembelian' }, { label: order ? 'Ubah' : 'Buat' }]

  if (!canManage)
    return (
      <Page crumbs={crumbs} title={title}>
        <Card variant="outlined">
          <Empty
            title="Anda tidak punya izin"
            hint="Membuat pembelian butuh izin Kelola pembelian. Minta pemilik toko menambahkannya ke peran Anda."
          />
        </Card>
      </Page>
    )

  if (order && order.status !== 'draft')
    return (
      <Page crumbs={crumbs} title={title}>
        <Card variant="outlined">
          <Empty title="Hanya draf yang bisa diubah" hint="Pembelian ini sudah disetujui atau dibatalkan." />
        </Card>
      </Page>
    )

  if (suppliers.length === 0 || productTotal === 0)
    return (
      <Page crumbs={crumbs} title={title}>
        <Card variant="outlined">
          <Empty
            title={suppliers.length === 0 ? 'Belum ada pemasok' : 'Belum ada produk berstok'}
            hint={
              suppliers.length === 0 ? 'Tambahkan pemasok dulu.' : 'Tambahkan produk berjenis Barang di katalog dulu.'
            }
            action={
              <Button width="auto" asChild type="outline">
                <Link to={suppliers.length === 0 ? '/pemasok' : '/catalog/products'}>
                  {suppliers.length === 0 ? 'Buka pemasok' : 'Buka katalog'}
                </Link>
              </Button>
            }
          />
        </Card>
      </Page>
    )

  const set = (i: number, patch: Partial<Line>) => {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))
    // An edited field drops its own error (and the duplicate/total notes that depend on it) until the next submit.
    setErrors((e) => clearKeys(e, [...Object.keys(patch).map((k) => `lines.${i}.${k}`), 'lines']))
  }
  // Preview only: pos-api computes the stored total.
  const total = lines.reduce((sum, l) => sum + (toInt(l.qty) * toMoney(l.unitCost) || 0), 0)
  // A saved line's product shows by name before any search (it may not be on the first page).
  const savedProducts: StockProduct[] =
    order?.lines.map((l) => ({ id: l.productId, name: l.productName, sku: l.sku, costPrice: l.unitCost ?? 0 })) ?? []

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (lock.current) return
    const local = validateOrder({ supplierId, lines })
    setErrors(local)
    if (Object.keys(local).length) return setError(local.lines ?? 'Periksa kembali isian yang ditandai.')
    lock.current = true
    setBusy(true)
    setError(undefined)
    const r = await act(
      () =>
        (order ? updateOrder : createOrder)({
          data: {
            id: order?.id,
            supplierId,
            paymentMethod: paymentMethod.trim() || null,
            note: note.trim() || null,
            dueDate: dueDate || null,
            lines: lines.map((l) => ({
              productId: l.productId,
              qty: toInt(l.qty),
              unitCost: toMoney(l.unitCost),
              expiresAt: l.expiresAt || null,
            })),
          },
        }),
      order ? 'Draf pembelian diperbarui' : 'Pembelian disimpan sebagai draf',
      'menyimpan pembelian',
    )
    lock.current = false
    setBusy(false)
    if (!r.ok) {
      setErrors(r.errors)
      return setError(r.errors.lines ?? r.error)
    }
    if (r.res.ok) await navigate({ to: '/pembelian/$id', params: { id: order?.id ?? r.res.id! } })
  }

  return (
    <Page crumbs={crumbs} title={title}>
      <form onSubmit={submit} noValidate className="space-y-6">
        <Card variant="outlined" padding="large">
          <div className="grid gap-4 lg:grid-cols-2">
            <Select
              label={req('Pemasok')}
              error={errors.supplierId}
              options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
              value={supplierId}
              onValueChange={(v) => {
                setSupplierId(v)
                setErrors((e) => clearKeys(e, ['supplierId']))
              }}
              showSearch
            />
            <TextField
              label="Metode pembayaran"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              maxLength={60}
              error={errors.paymentMethod}
              placeholder="Tunai, Transfer, Tempo…"
            />
            <TextField
              label="Jatuh tempo (boleh kosong)"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              error={errors.dueDate}
            />
            <div className="lg:col-span-2">
              <TextField
                label="Catatan"
                multiline
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                error={errors.note}
                maxLength={500}
              />
            </div>
          </div>
        </Card>
        <Card variant="outlined" padding="none">
          <div className="flex items-center justify-between p-4">
            <Text as="h2" variant="h6" weight="bold">
              Barang
            </Text>
            <Button
              width="auto"
              size="small"
              type="outline"
              onClick={() => setLines((ls) => [...ls, { productId: '', qty: '1', unitCost: '', expiresAt: '' }])}
            >
              <Icon name="plus" size="sm" /> Tambah barang
            </Button>
          </div>
          {/* In-place product picker: the scroller must not clip its list (a portalled list closes on a real click). */}
          <Table density="comfortable" containerClassName="overflow-visible" className="max-lg:block">
            <TableHeader className="max-lg:hidden">
              <TableRow>
                <TableHead>{req('Produk')}</TableHead>
                <TableHead className="w-24">{req('Jumlah')}</TableHead>
                <TableHead className="w-36">{req('Harga beli')}</TableHead>
                <TableHead className="w-40">Kedaluwarsa (boleh kosong)</TableHead>
                <TableHead className="text-right">Subtotal</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody className="max-lg:block">
              {lines.map((l, i) => (
                <TableRow key={i} className="max-lg:grid max-lg:grid-cols-[1fr_1fr_auto] max-lg:items-end max-lg:gap-x-3">
                  <TableCell className="lg:min-w-44 max-lg:col-span-full max-lg:block">
                    <span className="mb-1 block text-xs text-default-secondary lg:hidden">Produk</span>
                    <ProductPicker
                      label={`Produk baris ${i + 1}`}
                      error={errors[`lines.${i}.productId`]}
                      initial={products}
                      known={savedProducts}
                      value={l.productId}
                      onPick={(p) => {
                        setRecipeSold((ids) => trackRecipeSold(ids, p))
                        set(i, { productId: p.id, unitCost: l.unitCost || String(p.costPrice || '') })
                      }}
                    />
                    {recipeSold.has(l.productId) && (
                      <Alert variant="warning" size="small" className="mt-2">
                        {RECIPE_STOCK_WARNING}
                      </Alert>
                    )}
                  </TableCell>
                  <TableCell className="max-lg:block">
                    <span className="mb-1 block text-xs text-default-secondary lg:hidden">Jumlah</span>
                    <TextField
                      aria-label={`Jumlah baris ${i + 1}`}
                      size="small"
                      inputMode="numeric"
                      required
                      error={errors[`lines.${i}.qty`]}
                      value={l.qty}
                      onChange={(e) => set(i, { qty: e.target.value })}
                    />
                  </TableCell>
                  <TableCell className="max-lg:block">
                    <span className="mb-1 block text-xs text-default-secondary lg:hidden">Harga beli</span>
                    <TextField
                      aria-label={`Harga beli baris ${i + 1}`}
                      size="small"
                      prefix="Rp"
                      inputMode="text"
                      required
                      error={errors[`lines.${i}.unitCost`] ?? moneyTextError(l.unitCost)}
                      value={l.unitCost}
                      onChange={(e) => set(i, { unitCost: formatMoneyInput(e.target.value, l.unitCost) })}
                    />
                    <MoneyPreview value={l.unitCost} />
                  </TableCell>
                  <TableCell className="max-lg:col-span-full max-lg:block">
                    <span className="mb-1 block text-xs text-default-secondary lg:hidden">Tanggal kedaluwarsa</span>
                    <TextField
                      aria-label={`Tanggal kedaluwarsa baris ${i + 1}`}
                      size="small"
                      type="date"
                      error={errors[`lines.${i}.expiresAt`]}
                      value={l.expiresAt ?? ''}
                      onChange={(e) => set(i, { expiresAt: e.target.value })}
                    />
                  </TableCell>
                  <TableCell className="text-right max-lg:order-last max-lg:col-span-full max-lg:block">
                    <span className="text-xs text-default-secondary lg:hidden">Subtotal </span>
                    {rupiah(toInt(l.qty) * toMoney(l.unitCost) || 0)}
                  </TableCell>
                  <TableCell className="max-lg:block">
                    <Button
                      iconOnly
                      aria-label={`Hapus baris ${i + 1}`}
                      size="small"
                      className="min-h-11"
                      type="text"
                      color="danger"
                      disabled={lines.length === 1}
                      onClick={() => {
                        setLines((ls) => ls.filter((_, j) => j !== i))
                        setErrors({}) // line keys shift with the rows
                      }}
                    >
                      <Icon name="trash" size="sm" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="flex justify-end gap-6 p-4 text-lg font-bold">
            <span>Total</span>
            <span>{rupiah(total)}</span>
          </p>
        </Card>
        <ErrorText>{error}</ErrorText>
        <ActionRow>
          <Button width="auto" asChild type="outline" color="light" disabled={busy}>
            {order ? (
              <Link to="/pembelian/$id" params={{ id: order.id }}>
                Batal
              </Link>
            ) : (
              <Link to="/pembelian">Batal</Link>
            )}
          </Button>
          <Button width="auto" htmlType="submit" isLoading={busy}>
            Simpan sebagai draf
          </Button>
        </ActionRow>
      </form>
    </Page>
  )
}
