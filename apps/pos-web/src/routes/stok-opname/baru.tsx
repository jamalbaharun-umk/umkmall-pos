import { OfflineSaveNote, stopWhenOffline } from '@/components/offline-save-note'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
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
import { useMemo, useState, type FormEvent, useRef } from 'react'
import { notifySuccess, showError } from '@/lib/feedback'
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
} from '@/components/pos-page'
import { clearKeys } from '../../lib/form-checks'
import { useCan } from '@/components/shell'
import { createOpname, findCountProduct, loadCountCategories, loadCountList, loadOpnameForm } from '../pembelian/-api'
import { blankLine, countedLines, fillLines, lineOf, skippedCount, systemText, type CountProduct } from './-count'
import { type OpnameLine as Line, validateOpname } from '../pembelian/-validate'
import { ActionRow } from '@/components/action-row'
import { ProductPicker } from '@/components/product-picker'
import { SearchPicker } from '@/components/search-picker'
import { searchCategories } from '../catalog/-api'

// Lakasir's create stock opname plus its items (product, counted qty, reason) on one screen.
export const Route = createFileRoute('/stok-opname/baru')({
  loader: async () => ({ ...(await loadOpnameForm()), categories: await loadCountCategories() }),
  component: NewOpnamePage,
  pendingComponent: Pending,
  errorComponent: LoadError,
})

const ALL = 'all'
const ALL_COUNTED = [{ id: ALL, name: 'Semua produk berstok' }]
const asCountChoice = (c: { id: string; name: string }) => ({ id: c.id, name: `Kategori ${c.name}` })

function NewOpnamePage() {
  const { products, productTotal, categories } = Route.useLoaderData()
  const countCategories = useMemo(() => categories.map(asCountChoice), [categories])
  const navigate = useNavigate()
  const [note, setNote] = useState('')
  const [lines, setLines] = useState<Line[]>([blankLine()])
  // a6-08: products put on the list by "Isi daftar" or a scan, with the stock the POS holds for them.
  const [known, setKnown] = useState<ReadonlyMap<string, CountProduct>>(new Map())
  const [fillFrom, setFillFrom] = useState(ALL)
  const [filling, setFilling] = useState(false)
  const [code, setCode] = useState('')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false) // state lags a burst of clicks; the ref does not

  const canManage = useCan('purchasing.manage')

  if (!canManage)
    return (
      <Page crumbs={[{ label: 'Hitung stok', to: '/stok-opname' }, { label: 'Buat' }]} title="Hitung stok baru">
        <Card variant="outlined">
          <Empty kind="lock"
            title="Anda tidak punya izin"
            hint="Hitung stok butuh izin Kelola pembelian. Minta pemilik toko menambahkannya ke peran Anda."
          />
        </Card>
      </Page>
    )

  if (productTotal === 0)
    return (
      <Page crumbs={[{ label: 'Hitung stok', to: '/stok-opname' }, { label: 'Buat' }]} title="Hitung stok baru">
        <Card variant="outlined">
          <Empty kind="box"
            title="Belum ada produk berstok"
            hint="Tambahkan produk berjenis Barang di katalog dulu."
            action={
              <Button width="auto" asChild type="outline">
                <Link to="/catalog/products">Buka katalog</Link>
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

  const remember = (list: readonly CountProduct[]) =>
    setKnown((m) => {
      const next = new Map(m)
      for (const p of list) next.set(p.id, p)
      return next
    })
  const focusCount = (i: number) => setTimeout(() => document.getElementById(`count-${i}`)?.focus(), 0)

  async function fill() {
    if (filling) return
    setFilling(true)
    try {
      const list = await loadCountList({ data: { categoryId: fillFrom === ALL ? undefined : fillFrom } })
      remember(list)
      setLines((ls) => fillLines(ls, list))
      setErrors({})
      notifySuccess(list.length ? `${list.length} produk masuk daftar hitung` : 'Tidak ada produk berstok di pilihan ini')
    } catch (err) {
      showError(err, 'mengisi daftar hitung')
    } finally {
      setFilling(false)
    }
  }

  // A scanner types the code and Enter: the product's line gets the cursor, or a new line is added for it.
  async function scan() {
    const typed = code.trim()
    if (!typed) return
    try {
      const p = await findCountProduct({ data: typed })
      if (!p) return showError({ status: 404, error: `Kode ${typed} tidak cocok dengan produk berstok.` }, { action: 'mencari produk', title: 'Produk tidak ditemukan' })
      remember([p])
      setCode('')
      const at = lineOf(lines, p.id)
      if (at >= 0) return focusCount(at)
      const next = fillLines(lines, [p])
      setLines(next)
      focusCount(next.length - 1)
    } catch (err) {
      showError(err, 'mencari produk')
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (lock.current) return
    // a6-08: a listed product left blank was not counted; it is skipped, not an error.
    const local = validateOpname(lines)
    lines.forEach((l, i) => {
      if (l.productId && !l.countedQty.trim() && !l.reason.trim()) delete local[`lines.${i}.countedQty`]
    })
    const toSave = countedLines(lines)
    if (toSave.length === 0) local.lines = 'Isi jumlah hitung paling tidak satu produk.'
    setErrors(local)
    if (Object.keys(local).length) return setError(local.lines ?? 'Periksa kembali isian yang ditandai.')
    if (stopWhenOffline()) return
    lock.current = true
    setBusy(true)
    setError(undefined)
    const r = await act(
      () =>
        createOpname({
          data: {
            note: note.trim() || null,
            lines: toSave.map((l) => ({
              productId: l.productId,
              countedQty: Number(l.countedQty.trim()),
              reason: l.reason.trim() || null,
            })),
          },
        }),
      'Hitung stok disimpan, tinggal disetujui',
      'menyimpan hitung stok',
    )
    lock.current = false
    setBusy(false)
    if (!r.ok) {
      setErrors(r.errors)
      return setError(r.error)
    }
    if (r.res.ok) await navigate({ to: '/stok-opname/$id', params: { id: r.res.id! } })
  }

  return (
    <Page crumbs={[{ label: 'Hitung stok', to: '/stok-opname' }, { label: 'Buat' }]} title="Hitung stok baru">
      <Alert variant="info" treatment="accent">
        Jumlah yang Anda hitung menggantikan stok saat hasil hitung disetujui; penjualan sebelum itu ikut terhitung.
      </Alert>
      <form onSubmit={submit} noValidate className="space-y-6">
        <Card variant="outlined" padding="large">
          <TextField
            label="Catatan"
            multiline
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            error={errors.note}
            maxLength={500}
            placeholder="Misal: hitung akhir bulan, rak depan"
          />
        </Card>
        <Card variant="outlined" padding="large">
          <div className="flex flex-col gap-4">
            <Text as="h2" variant="h6" weight="bold">
              Isi daftar sekaligus
            </Text>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <SearchPicker
                label="Produk yang dihitung"
                noun="kategori"
                initial={countCategories}
                lead={ALL_COUNTED}
                search={async (q) => (await searchCategories({ data: q })).map(asCountChoice)}
                value={fillFrom}
                onPick={(c) => setFillFrom(c.id)}
              />
              <Button width="auto" type="outline" className="min-h-11" isLoading={filling} onClick={fill}>
                Isi daftar
              </Button>
            </div>
            <TextField
              label="Scan atau ketik barcode / SKU"
              leadingAdornment={<Icon name="search" size="sm" />}
              placeholder="Lalu tekan Enter"
              value={code}
              maxLength={64}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                e.preventDefault()
                void scan()
              }}
            />
            <p className="text-sm text-default-secondary">
              Jumlah yang dikosongkan berarti produk itu tidak dihitung: stoknya tidak berubah.
            </p>
          </div>
        </Card>
        <Card variant="outlined" padding="none">
          <div className="flex items-center justify-between p-4">
            <Text as="h2" variant="h6" weight="bold">
              Hasil hitung
            </Text>
            <Button width="auto" size="small" type="outline" className="min-h-11" onClick={() => setLines((ls) => [...ls, blankLine()])}>
              <Icon name="plus" size="sm" /> Tambah produk
            </Button>
          </div>
          {/* In-place product picker: the scroller must not clip its list (a portalled list closes on a real click).
              R10 a6-01: the row stacks below 1024 px, so a tablet with the side menu open keeps the Alasan field wide. */}
          <Table density="comfortable" containerClassName="overflow-visible" className="max-lg:block">
            <TableHeader className="max-lg:hidden">
              <TableRow>
                <TableHead>{req('Produk')}</TableHead>
                <TableHead className="w-40">Jumlah dihitung</TableHead>
                <TableHead>Alasan</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody className="max-lg:block">
              {lines.map((l, i) => (
                <TableRow key={i} className="max-lg:grid max-lg:grid-cols-[1fr_auto] max-lg:items-end max-lg:gap-x-3">
                  <TableCell className="lg:min-w-56 max-lg:col-span-full max-lg:block">
                    <span className="mb-1 block text-xs text-default-secondary lg:hidden">Produk</span>
                    <ProductPicker
                      label={`Produk baris ${i + 1}`}
                      error={errors[`lines.${i}.productId`]}
                      initial={products}
                      known={[...known.values()].map((p) => ({ id: p.id, name: p.name, sku: p.sku, costPrice: 0 }))}
                      value={l.productId}
                      onPick={(p) => set(i, { productId: p.id })}
                    />
                  </TableCell>
                  <TableCell className="max-lg:col-span-full max-lg:block">
                    <span className="mb-1 block text-xs text-default-secondary lg:hidden">Jumlah dihitung</span>
                    <TextField
                      id={`count-${i}`}
                      aria-label={`Jumlah dihitung baris ${i + 1}`}
                      size="small"
                      inputMode="numeric"
                      placeholder="Kosong = lewati"
                      error={errors[`lines.${i}.countedQty`]}
                      value={l.countedQty}
                      onChange={(e) => set(i, { countedQty: e.target.value })}
                    />
                    {systemText(known.get(l.productId)) && (
                      <span className="mt-1 block text-xs text-default-secondary">{systemText(known.get(l.productId))}</span>
                    )}
                  </TableCell>
                  <TableCell className="max-lg:block">
                    <span className="mb-1 block text-xs text-default-secondary lg:hidden">Alasan</span>
                    <TextField
                      aria-label={`Alasan baris ${i + 1}`}
                      size="small"
                      placeholder="Rusak, hilang, kedaluwarsa…"
                      error={errors[`lines.${i}.reason`]}
                      value={l.reason}
                      onChange={(e) => set(i, { reason: e.target.value })}
                      maxLength={200}
                    />
                  </TableCell>
                  <TableCell className="max-lg:block">
                    <Button
                      iconOnly
                      aria-label={`Hapus baris ${i + 1}`}
                      size="small"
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
        </Card>
        {skippedCount(lines) > 0 && (
          <p className="text-sm text-default-secondary">
            {skippedCount(lines)} produk belum diisi jumlahnya dan dilewati saat disimpan.
          </p>
        )}
        <ErrorText>{error}</ErrorText>
        <OfflineSaveNote what="Hitung stok" />
        <ActionRow>
          <Button width="auto" asChild type="outline" color="light" disabled={busy}>
            <Link to="/stok-opname">Batal</Link>
          </Button>
          <Button width="auto" htmlType="submit" isLoading={busy}>
            Simpan hasil hitung
          </Button>
        </ActionRow>
      </form>
    </Page>
  )
}
