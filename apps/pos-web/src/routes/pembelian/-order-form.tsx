import { OfflineSaveNote, stopWhenOffline, useOnline } from '@/components/offline-save-note'
import { useActorId } from '@/components/shell'
import { deviceStore } from '@/lib/outbox'
import { OFFLINE_PURCHASE_NOTE, PURCHASE_OUTBOX_CHANGED, purchaseOutbox, SAVED_PURCHASE_TEXT } from './-outbox'
import { QueuedPurchases } from './-outbox-panel'
import { notifySuccess, showError } from '@/lib/feedback'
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
import { useEffect, useMemo, useState, type FormEvent, useRef } from 'react'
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
import {
  createOrder,
  loadProductUnits,
  type Order,
  saveReceived,
  searchSuppliers,
  type StockProduct,
  type Supplier,
  updateOrder,
} from './-api'
import { refused, useAttemptKey } from './-money-dialogs'
import { defaultBuyUnit, defaultPay, type Drawer, lineBody, needsShift, orderTotal, perBase, type ProductUnits, withMeasures } from './-received'
import { PaymentStep, SupplierDialog } from './-received-parts'
import { formatMoneyInput, moneyTextError } from '../../lib/money-input'
import {
  type MethodPick,
  OTHER_METHOD,
  PURCHASE_METHODS,
  type OrderLine as Line,
  methodPick,
  methodValue,
  toInt,
  toMoney,
  validateOrder,
} from './-validate'
import { ActionRow } from '@/components/action-row'
import { ProductPicker } from '@/components/product-picker'
import { SearchPicker } from '@/components/search-picker'
import { RECIPE_STOCK_WARNING, trackRecipeSold, trackUntracked, UNTRACKED_PURCHASE_NOTE } from '@/lib/product-search'

const NO_DRAWER: Drawer = { canUse: false, open: false, autoOpen: false }

/**
 * The purchase form: create (no `order`) or edit a draft (`order`). Header grid plus a line table, like Lakasir's
 * create purchasing with its stock relation manager on one screen. A new purchase (feature 61) goes on to a payment
 * step and is saved received and, when Lunas, paid in one step; it can still be kept as a draft.
 */
export function OrderForm({
  suppliers: loadedSuppliers,
  products,
  productTotal,
  order,
  drawer: loadedDrawer = NO_DRAWER,
}: {
  suppliers: Supplier[]
  products: StockProduct[]
  productTotal: number
  order?: Order
  drawer?: Drawer
}) {
  const navigate = useNavigate()
  const [suppliers, setSuppliers] = useState(loadedSuppliers)
  const [addingSupplier, setAddingSupplier] = useState(false)
  // R10 a6-03: a new purchase starts on "Pilih pemasok", so it is never saved under a supplier nobody chose.
  const [supplierId, setSupplierId] = useState(order?.supplierId ?? '')
  const [supplierName, setSupplierName] = useState(order?.supplierName ?? '')
  const knownSupplier = useMemo(() => (order ? [{ id: order.supplierId, name: order.supplierName } as Supplier] : []), [order])
  const [method, setMethod] = useState<MethodPick>(() => (order ? methodPick(order.paymentMethod) : { choice: 'Tunai', other: '' }))
  const paymentMethod = methodValue(method)
  const [note, setNote] = useState(order?.note ?? '')
  const [dueDate, setDueDate] = useState(order?.dueDate ?? '')
  const [lines, setLines] = useState<Line[]>(
    order?.lines.map((l) =>
      l.unitCount != null && l.unitPrice != null
        ? { productId: l.productId, qty: String(l.unitCount), unitCost: String(l.unitPrice), expiresAt: l.expiresAt ?? '' }
        : { productId: l.productId, qty: String(l.qty), unitCost: String(l.unitCost ?? ''), expiresAt: l.expiresAt ?? '' },
    ) ?? [{ productId: '', qty: '1', unitCost: '', expiresAt: '' }],
  )
  // "Dibeli per" (feature 61): each picked product's base unit and other units, fetched once per product.
  const [unitsOf, setUnitsOf] = useState<Record<string, ProductUnits>>({})
  const [step, setStep] = useState<'lines' | 'pay'>('lines')
  const [drawer, setDrawer] = useState(loadedDrawer)
  const [pay, setPay] = useState(() => defaultPay(loadedDrawer))
  const [saving, setSaving] = useState(false)
  const key = useAttemptKey([supplierId, paymentMethod, note, dueDate, lines, pay])
  const actorId = useActorId()
  const online = useOnline()

  async function fetchUnits(productId: string): Promise<ProductUnits | undefined> {
    if (unitsOf[productId]) return unitsOf[productId]
    const loaded = await loadProductUnits({ data: productId }).catch(() => undefined)
    const u = loaded && withMeasures(loaded)
    if (u) setUnitsOf((m) => ({ ...m, [productId]: u }))
    return u
  }

  // A saved draft's lines bought per a unit find that unit again by its name (the line keeps a snapshot, not the id).
  useEffect(() => {
    order?.lines.forEach((l, i) => {
      void fetchUnits(l.productId).then((u) => {
        const match = l.unitName ? u?.units.find((x) => x.name === l.unitName) : undefined
        if (match) setLines((ls) => ls.map((x, j) => (j === i ? { ...x, unitId: match.id } : x)))
      })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the saved lines
  }, [])
  const [errors, setErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false) // state lags a burst of clicks; the ref does not
  // UMK-2162: products whose recipe deducts its ingredients on sale; a purchase of one is allowed but warned about.
  const [recipeSold, setRecipeSold] = useState(() => new Set(products.filter((p) => p.deductsIngredients).map((p) => p.id)))
  const [untracked, setUntracked] = useState(() => new Set(products.filter((p) => p.untracked).map((p) => p.id)))

  const canManage = useCan('purchasing.manage')
  const title = order ? `Ubah pembelian dari ${order.supplierName}` : 'Pembelian baru'
  const crumbs = [{ label: 'Pembelian', to: '/pembelian' }, { label: order ? 'Ubah' : 'Buat' }]

  if (!canManage)
    return (
      <Page crumbs={crumbs} title={title}>
        <Card variant="outlined">
          <Empty kind="lock"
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
          <Empty kind="lock" title="Pembelian ini tidak bisa diubah lagi" hint="Barangnya sudah datang, atau pembeliannya dibatalkan." />
        </Card>
      </Page>
    )

  if (productTotal === 0)
    return (
      <Page crumbs={crumbs} title={title}>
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
  const unitOf = (l: Line) => unitsOf[l.productId]?.units.find((u) => u.id === l.unitId)
  const base = (l: Line) => unitsOf[l.productId]?.unit ?? 'pcs'
  /** "dus" for a line bought per Dus, else the product's base unit. */
  const unitName = (l: Line) => (unitOf(l)?.name ?? base(l)).toLowerCase()
  /** "= 80 pcs. Rp2.750 per pcs (dibulatkan)." for a line bought per a unit. */
  const baseNote = (l: Line) => {
    const b = perBase(l, unitOf(l))
    if (!b) return undefined
    return `= ${b.qty} ${base(l)}. ${rupiah(b.costEach)} per ${base(l)}${b.rounded ? ' (dibulatkan)' : ''}.`
  }
  // Preview only, as the invoice reads: pos-api computes the stored total.
  const total = orderTotal(lines)
  // A saved line's product shows by name before any search (it may not be on the first page).
  const savedProducts: StockProduct[] =
    order?.lines.map((l) => ({ id: l.productId, name: l.productName, sku: l.sku, costPrice: l.unitCost ?? 0 })) ?? []

  /** Step 1 of a new purchase: checked here, then on to the payment step. */
  function next() {
    const local = validateOrder({ supplierId, lines, method })
    setErrors(local)
    if (Object.keys(local).length) return setError(local.lines ?? 'Periksa kembali isian yang ditandai.')
    setError(undefined)
    setStep('pay')
  }

  /** "Simpan pembelian": written, received and, when Lunas, paid in full in one step (feature 61). */
  function keepOnPhone(body: Record<string, unknown>): boolean {
    const kept = purchaseOutbox.add(deviceStore(), { key, actorId, body, supplierName: supplierName || 'Pemasok', total, savedAt: new Date().toISOString() })
    if (!kept) return false
    window.dispatchEvent(new Event(PURCHASE_OUTBOX_CHANGED))
    notifySuccess(SAVED_PURCHASE_TEXT)
    // Stay here: without signal the purchase list cannot load. The form starts over for the next purchase.
    setStep('lines')
    setNote('')
    setDueDate('')
    setLines([{ productId: '', qty: '1', unitCost: '', expiresAt: '' }])
    setErrors({})
    return true
  }

  async function saveAll() {
    // No offline stop here: "Simpan, barang masuk" is the step the purchase outbox (PR 230) queues without signal.
    if (lock.current || needsShift(pay, drawer)) return
    lock.current = true
    setSaving(true)
    const body = {
      supplierId,
      paymentMethod,
      note: note.trim() || null,
      dueDate: pay.lunas ? null : dueDate || null,
      lines: lines.map(lineBody),
      payment: pay.lunas ? { source: pay.source } : null,
    }
    try {
      // A call that never left the phone throws: that is no signal too, like an answer of status 0.
      const res = await saveReceived({ data: { key, body } }).catch(
        (): Awaited<ReturnType<typeof saveReceived>> => ({ ok: false, status: 0, error: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }),
      )
      // R10 a7-02: no signal. The purchase waits on this phone under the same key and is sent when the signal is back.
      if (!res.ok && res.status === 0 && keepOnPhone(body)) return
      if (!res.ok) {
        setErrors(res.errors ?? {})
        if (res.errors && Object.keys(res.errors).some((k) => k === 'supplierId' || k.startsWith('lines'))) setStep('lines')
        return refused(res, 'menyimpan pembelian', 'purchase')
      }
      notifySuccess(pay.lunas ? 'Pembelian dicatat dan lunas' : 'Pembelian dicatat, belum dibayar')
      await navigate({ to: '/pembelian/$id', params: { id: res.data.id } })
    } catch (err) {
      showError(err, 'menyimpan pembelian')
    } finally {
      lock.current = false
      setSaving(false)
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (lock.current) return
    const local = validateOrder({ supplierId, lines, method })
    setErrors(local)
    if (Object.keys(local).length) return setError(local.lines ?? 'Periksa kembali isian yang ditandai.')
    if (stopWhenOffline()) return
    lock.current = true
    setBusy(true)
    setError(undefined)
    const r = await act(
      () =>
        (order ? updateOrder : createOrder)({
          data: {
            id: order?.id,
            supplierId,
            paymentMethod,
            note: note.trim() || null,
            dueDate: dueDate || null,
            lines: lines.map(lineBody),
          },
        }),
      order ? 'Pembelian diperbarui' : 'Pembelian disimpan, barang belum datang',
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
        {/* R10 a7-02: purchases kept on this phone without signal, at the top where the owner looks after saving. */}
        {!order && <QueuedPurchases />}
        <SupplierDialog
          open={addingSupplier}
          onClose={() => setAddingSupplier(false)}
          onSaved={(sup) => {
            setSuppliers((list) => [...list, sup].sort((a, b) => a.name.localeCompare(b.name)))
            setSupplierId(sup.id)
            setSupplierName(sup.name)
            setErrors((e) => clearKeys(e, ['supplierId']))
            setAddingSupplier(false)
          }}
        />
        {step === 'pay' && (
          <Card variant="outlined" padding="large">
            <PaymentStep
              total={total}
              pay={pay}
              onPay={setPay}
              drawer={drawer}
              onDrawer={setDrawer}
              dueDate={dueDate}
              onDueDate={setDueDate}
              dueError={errors.dueDate}
            />
          </Card>
        )}
        <Card variant="outlined" padding="large" className={step === 'pay' ? 'hidden' : undefined}>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-2">
              {suppliers.length > 0 || order ? (
                <SearchPicker
                  label={req('Pemasok')}
                  noun="pemasok"
                  error={errors.supplierId}
                  initial={suppliers}
                  known={knownSupplier}
                  search={(q) => searchSuppliers({ data: q })}
                  value={supplierId}
                  onPick={(sup) => {
                    setSupplierId(sup.id)
                    setSupplierName(sup.name)
                    setErrors((e) => clearKeys(e, ['supplierId']))
                  }}
                />
              ) : (
                <p className="text-sm text-default-secondary">
                  {req('Pemasok')} Belum ada pemasok. Tambahkan dulu, cukup namanya.
                  {errors.supplierId && <span className="block text-default-error">{errors.supplierId}</span>}
                </p>
              )}
              <Button
                htmlType="button"
                width="auto"
                size="small"
                type={suppliers.length ? 'text' : 'outline'}
                className="min-h-11 self-start"
                onClick={() => setAddingSupplier(true)}
              >
                <Icon name="plus" size="sm" /> Tambah pemasok baru
              </Button>
            </div>
            <div className="flex flex-col gap-2">
              <Select
                label="Cara bayar ke pemasok"
                options={[...PURCHASE_METHODS, OTHER_METHOD].map((m) => ({ value: m, label: m }))}
                value={method.choice}
                placeholder="Pilih cara bayar"
                error={method.choice === OTHER_METHOD ? undefined : errors.paymentMethod}
                onValueChange={(v) => {
                  setMethod((m) => ({ ...m, choice: v }))
                  setErrors((e) => clearKeys(e, ['paymentMethod']))
                }}
              />
              {method.choice === OTHER_METHOD && (
                <TextField
                  label="Tulis cara bayarnya"
                  value={method.other}
                  onChange={(e) => {
                    setMethod((m) => ({ ...m, other: e.target.value }))
                    setErrors((er) => clearKeys(er, ['paymentMethod']))
                  }}
                  maxLength={60}
                  error={errors.paymentMethod}
                  placeholder="Contoh: Giro"
                />
              )}
            </div>
            {order && (
              <TextField
                label="Jatuh tempo (boleh kosong)"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                error={errors.dueDate}
              />
            )}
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
        <Card variant="outlined" padding="none" className={step === 'pay' ? 'hidden' : undefined}>
          <div className="p-4">
            <Text as="h2" variant="h6" weight="bold">
              Barang
            </Text>
          </div>
          {/* In-place product picker: the scroller must not clip its list (a portalled list closes on a real click). */}
          <Table density="comfortable" containerClassName="overflow-visible" className="max-lg:block">
            <TableHeader className="max-lg:hidden">
              <TableRow>
                <TableHead>{req('Produk')}</TableHead>
                <TableHead className="w-36">Dibeli per</TableHead>
                <TableHead className="w-24">{req('Jumlah')}</TableHead>
                <TableHead className="w-36">{req('Harga per satuan')}</TableHead>
                <TableHead className="w-40">Kedaluwarsa (boleh kosong)</TableHead>
                <TableHead className="text-right">Total baris</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody className="max-lg:block">
              {lines.map((l, i) => (
                <TableRow key={i} className="lg:[&>td]:align-top max-lg:grid max-lg:grid-cols-[1fr_1fr_auto] max-lg:items-end max-lg:gap-x-3">
                  <TableCell className="lg:min-w-44 max-lg:col-span-full max-lg:block">
                    <span className="mb-1 block text-xs text-default-secondary lg:hidden">Produk</span>
                    <ProductPicker
                      label={`Produk baris ${i + 1}`}
                      error={errors[`lines.${i}.productId`]}
                      initial={products}
                      known={savedProducts}
                      value={l.productId}
                      use="purchase"
                      onPick={(p) => {
                        setRecipeSold((ids) => trackRecipeSold(ids, p))
                        setUntracked((ids) => trackUntracked(ids, p))
                        set(i, { productId: p.id, unitId: undefined, unitCost: l.unitCost || String(p.costPrice || '') })
                        // R9 a7-01: flour counted in gram starts per kg, its price per kg (Rp15 per gram is Rp15.000).
                        void fetchUnits(p.id).then((u) => {
                          const d = defaultBuyUnit(u)
                          if (d) set(i, { unitId: d.id, ...(l.unitCost ? {} : { unitCost: p.costPrice ? String(p.costPrice * d.unitQty) : '' }) })
                        })
                      }}
                    />
                    {untracked.has(l.productId) && (
                      <p className="mt-2 text-sm text-default-secondary">{UNTRACKED_PURCHASE_NOTE}</p>
                    )}
                    {recipeSold.has(l.productId) && (
                      <Alert variant="warning" size="small" className="mt-2">
                        {RECIPE_STOCK_WARNING}{' '}
                        <Link to="/resep" className="inline-flex min-h-11 items-center font-semibold underline">
                          Buka resep
                        </Link>
                      </Alert>
                    )}
                  </TableCell>
                  <TableCell className="max-lg:col-span-full max-lg:block">
                    <span className="mb-1 block text-xs text-default-secondary lg:hidden">Dibeli per</span>
                    <Select
                      aria-label={`Dibeli per baris ${i + 1}`}
                      size="small"
                      disabled={!l.productId}
                      options={[
                        { value: '', label: unitsOf[l.productId]?.unit ?? 'pcs' },
                        ...(unitsOf[l.productId]?.units ?? []).map((u) => ({
                          value: u.id,
                          label: `${u.name} (${u.unitQty} ${unitsOf[l.productId]?.unit ?? 'pcs'})`,
                        })),
                      ]}
                      value={l.unitId ?? ''}
                      onValueChange={(v) => set(i, { unitId: v || undefined })}
                    />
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
                    <span className="mb-1 block text-xs text-default-secondary lg:hidden">
                      Harga per {unitName(l)}
                    </span>
                    <TextField
                      aria-label={`Harga per ${unitName(l)} baris ${i + 1}`}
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
                    <span className="text-xs text-default-secondary lg:hidden">Total baris </span>
                    {rupiah(toInt(l.qty) * toMoney(l.unitCost) || 0)}
                    {baseNote(l) && <span className="block text-xs text-default-secondary">{baseNote(l)}</span>}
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
          {/* Design 61: the next line is added below the last one, where the eye already is. */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <Button
              htmlType="button"
              width="auto"
              size="small"
              type="outline"
              className="min-h-11"
              onClick={() => setLines((ls) => [...ls, { productId: '', qty: '1', unitCost: '', expiresAt: '' }])}
            >
              <Icon name="plus" size="sm" /> Tambah barang
            </Button>
            <p className="ml-auto flex gap-6 text-lg font-bold">
              <span>Total</span>
              <span>{rupiah(total)}</span>
            </p>
          </div>
        </Card>
        <ErrorText>{error}</ErrorText>
        {order ? (
          <OfflineSaveNote what="Perubahan pembelian" />
        ) : (
          !online && (
            <Alert variant="warning" size="small" role="status">
              {OFFLINE_PURCHASE_NOTE}
            </Alert>
          )
        )}
        {order ? (
          <ActionRow>
            <Button width="auto" asChild type="outline" color="light" disabled={busy}>
              <Link to="/pembelian/$id" params={{ id: order.id }}>
                Batal
              </Link>
            </Button>
            <Button width="auto" htmlType="submit" isLoading={busy}>
              Simpan, barang belum datang
            </Button>
          </ActionRow>
        ) : step === 'lines' ? (
          <ActionRow>
            <Button width="auto" htmlType="submit" type="outline" color="light" isLoading={busy}>
              Simpan, barang belum datang
            </Button>
            <Button width="auto" htmlType="button" disabled={busy} onClick={next}>
              Lanjut ke pembayaran
            </Button>
          </ActionRow>
        ) : (
          <ActionRow>
            <Button width="auto" htmlType="button" type="outline" color="light" disabled={saving} onClick={() => setStep('lines')}>
              Kembali
            </Button>
            <Button width="auto" htmlType="button" isLoading={saving} disabled={needsShift(pay, drawer)} onClick={saveAll}>
              Simpan, barang masuk
            </Button>
          </ActionRow>
        )}
      </form>
    </Page>
  )
}
