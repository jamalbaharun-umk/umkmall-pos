import { OfflineSaveNote, stopWhenOffline } from '@/components/offline-save-note'
import { MoneyPreview } from '@/components/money-shortcuts'
import { Alert, Button, CheckBox, Icon, Select, Switch, TextField, Upload, toast } from '@lapak/ui/primitives'
import { Link, useNavigate, useRouter } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { loadRestaurant } from '../../pengaturan/-restaurant-api'
import { notifySuccess, showError, type FailureLike } from '@/lib/feedback'
import { useConfirm } from '@/components/confirm'
import { Panel, RequiredLabel } from '@/components/page'
import { GENERIC_ERROR, placeErrors } from '@/lib/refusal'
import { firstFieldMessage, focusFirstInvalid } from '@/lib/field-focus'
import { shrinkImage } from '@/lib/shrink-image'
import { IMAGE_ERROR, moneyPlain, plainNumber, productErrors, splitImages, type Errors } from '@/lib/validate'
import { formatMoneyInput, moneyTextError } from '@/lib/money-input'
import {
  deleteImage,
  findBarcodeHolder,
  isStockedType,
  recordOpeningStock,
  saveProduct,
  uploadImage,
  type CategoryChoices,
  searchCategories,
  type Product,
  type ProductInput,
  type ProductType,
} from '../-api'
import { SearchPicker } from '@/components/search-picker'
import {
  MAX_TIERS,
  MAX_UNITS,
  TYPE_HELP,
  belowCostText,
  blankTier,
  blankUnit,
  clearRowErrors,
  createdToast,
  hasSellingPrice,
  hiddenSellingPrice,
  tierErrors,
  tierRowsOf,
  tiersToInput,
  typeOnCreate,
  unitErrors,
  unitHint,
  unitRowsOf,
  unitsToInput,
  type TierRow,
  type UnitRow,
} from './-helpers'
import { ActionRow } from '@/components/action-row'
import { useCan } from '@/components/shell'
import { ETALASE_TEXT, LOCK_TEXT, NEVER_TEXT, NOT_LIVE_TEXT, SAVED_TOAST, STALE_TEXT, storefrontRefusal } from './-storefront'
import { PackCostHelper } from './-pack-cost'
import { BarcodeScanSheet, canShowScan, primeBeep, useScanSupport } from '@/components/barcode-scanner'
import { fieldScanResult, normalizeCode, type ScanResult } from '@/lib/barcode-scan'

export const TYPE_LABEL: Record<ProductType, string> = {
  product: 'Barang',
  service: 'Jasa',
  non_stock: 'Tanpa stok',
  ingredient: 'Bahan baku',
  bundle: 'Paket',
}
/**
 * The types the form offers: a paket stays a paket (its items and slots live on it), and a product becomes one only
 * when it is made as one, while Paket is on.
 */
export function typeChoices(current: ProductType | undefined, bundlesOn: boolean) {
  const types = (Object.keys(TYPE_LABEL) as ProductType[]).filter((t) =>
    current === 'bundle' ? t === 'bundle' : t !== 'bundle' || (bundlesOn && !current),
  )
  return types.map((value) => ({ value, label: TYPE_LABEL[value] }))
}

const DEFAULT_CATEGORY = 'Umum'
const FIELD_LABELS: Record<string, string> = {
  name: 'Nama produk',
  categoryId: 'Kategori',
  sku: 'SKU',
  unit: 'Satuan',
  costPrice: 'Harga modal',
  sellingPrice: 'Harga jual',
  ojolPrice: 'Harga ojol',
  stock: 'Stok awal',
  lowStockThreshold: 'Batas stok menipis',
  barcodes: 'Barcode',
  units: 'Satuan lain',
  priceTiers: 'Harga grosir',
  file: 'Foto',
}
const FIELD_ORDER = ['file', 'name', 'barcodes', 'sku', 'categoryId', 'stock', 'lowStockThreshold', 'unit', 'costPrice', 'sellingPrice', 'ojolPrice', 'units', 'priceTiers']

const FIELDS = ['name', 'categoryId', 'sku', 'unit', 'costPrice', 'sellingPrice', 'ojolPrice', 'type', 'barcodes', 'lowStockThreshold', 'file', 'units', 'priceTiers', 'storefront'] as const

/**
 * Lakasir's product form: images, name, barcodes (repeater), SKU (blank = generated), category, stock (create only),
 * unit, initial and selling price, type. Create saves first, then records opening stock and uploads the images.
 */
export function ProductForm({ categories, product }: { categories: CategoryChoices; product?: Product }) {
  // Design 71 rule 6: the first 20 categories, searched on the server; "Umum" is the default, made on save when missing.
  const autoCategory = useMemo(() => (categories.umum ? [] : [{ id: '', name: `${DEFAULT_CATEGORY} (dibuat otomatis)` }]), [categories.umum])
  const knownCategory = useMemo(() => (product ? [product.category] : categories.umum ? [categories.umum] : []), [product, categories.umum])
  const navigate = useNavigate()
  const router = useRouter()
  const confirm = useConfirm()
  // UMK-1986: the camera fills one barcode row at a time.
  const scanSupport = useScanSupport()
  const [scanRow, setScanRow] = useState<number | null>(null)
  const blank = {
    name: '',
    sku: '',
    categoryId: categories.umum?.id ?? '',
    unit: 'PCS',
    costPrice: '',
    sellingPrice: '',
    ojolPrice: '',
    type: 'product' as ProductType,
    isActive: true,
    storefront: false,
    barcodes: [] as string[],
    stock: '',
    lowStockThreshold: '5',
    units: [] as UnitRow[],
    priceTiers: [] as TierRow[],
  }
  const [form, setForm] = useState(
    product
      ? {
          ...blank,
          name: product.name,
          sku: product.sku,
          categoryId: product.categoryId,
          unit: product.unit,
          costPrice: String(product.costPrice ?? 0),
          sellingPrice: String(product.sellingPrice),
          ojolPrice: product.ojolPrice ? String(product.ojolPrice) : '',
          type: product.type,
          isActive: product.isActive,
          storefront: product.storefront ?? false,
          barcodes: product.barcodes,
          lowStockThreshold: String(product.lowStockThreshold),
          units: unitRowsOf(product.units),
          priceTiers: tierRowsOf(product.priceTiers),
        }
      : blank,
  )
  // UMK-2385 design 76: "Harga ojol" shows while Mode restoran takes ojol orders, or when the product already has one.
  const [ojolOn, setOjolOn] = useState(false)
  // Design 77: "Paket" is a type to pick while Mode restoran and Paket are on (a paket keeps its type either way).
  const [bundlesOn, setBundlesOn] = useState(false)
  useEffect(() => {
    void loadRestaurant().then((r) => {
      setOjolOn(r.ok && r.data.enabled && r.data.orderTypes && r.data.ojol)
      setBundlesOn(r.ok && r.data.enabled && r.data.bundles)
    })
  }, [])
  const isBundle = form.type === 'bundle'
  const typeOptions = typeChoices(product?.type, bundlesOn)
  const showsOjol = hasSellingPrice(form.type) && (ojolOn || Boolean(product?.ojolPrice))
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [errors, setErrors] = useState<Errors>({})
  const storefrontRef = useRef<HTMLDivElement>(null)
  // Editing a field clears its message; the next submit checks again.
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [k]: v }))
    setErrors(({ [k]: _gone, ...rest }) => rest)
  }
  const belowCost = !hasSellingPrice(form.type) ? null : belowCostText(Number(moneyPlain(form.costPrice) || '0'), Number(moneyPlain(form.sellingPrice) || '0'), form.unit)
  const verb = product ? 'menyimpan produk' : 'membuat produk'
  const seesCost = useCan('reports.view')
  // V3-13 (design 70): the switch locks for a product that cannot be shown, judged on what the form holds now.
  const storefrontLock = storefrontRefusal({
    isActive: form.isActive,
    type: form.type,
    sellingPrice: hasSellingPrice(form.type) ? Number(moneyPlain(form.sellingPrice) || '0') : 0,
  })
  const fail = (failure: FailureLike | string) => {
    const f = typeof failure === 'string' ? { error: failure } : failure
    setError(f.error)
    showError(f, verb)
  }

  async function submit(e: FormEvent, again = false) {
    e.preventDefault()
    if (busy) return
    setError(undefined)
    const priced = hasSellingPrice(form.type)
    const costPrice = Number(moneyPlain(form.costPrice) || '0')
    const checked = priced ? form : { ...form, sellingPrice: String(hiddenSellingPrice(costPrice)) }
    const found = {
      ...productErrors(checked, Boolean(product)),
      ...unitErrors(form.units, form.unit || 'PCS'),
      ...(priced ? tierErrors(form.priceTiers, form.sellingPrice) : {}),
      ...(showsOjol && moneyTextError(form.ojolPrice) ? { ojolPrice: moneyTextError(form.ojolPrice)! } : {}),
    }
    setErrors(found)
    // L7-05 (design 50): a field the person can fix is said under that field and the page goes to it; no dialog.
    if (Object.keys(found).length) return focusFirstInvalid()
    if (stopWhenOffline()) return
    const sellingPrice = Number(moneyPlain(checked.sellingPrice))
    const input: ProductInput = {
      categoryId: form.categoryId,
      name: form.name.trim(),
      sku: form.sku.trim(),
      unit: form.unit.trim() || 'PCS',
      costPrice,
      sellingPrice,
      ...(showsOjol ? { ojolPrice: Number(moneyPlain(form.ojolPrice) || '0') || null } : {}),
      type: product ? form.type : typeOnCreate(form.type, form.stock),
      // g70-07: an edit sends Aktif only when it was changed here, so a stale form never re-activates a product another
      // device just turned off (pos-api then judges the Etalase switch on the stored state and says why).
      ...(product && form.isActive === product.isActive ? {} : { isActive: form.isActive }),
      // A locked switch sends nothing, so the stored choice stays for when the product can be shown again.
      ...(storefrontLock ? {} : { storefront: form.storefront }),
      lowStockThreshold: Number(plainNumber(form.lowStockThreshold) || '5'),
      barcodes: form.barcodes.map((b) => b.trim()).filter(Boolean),
      units: isBundle ? [] : unitsToInput(form.units),
      priceTiers: priced && !isBundle ? tiersToInput(form.priceTiers) : [],
    }
    setBusy(true)
    try {
      const saved = await saveProduct({ data: { id: product?.id, input } })
      if (saved.error) {
        const placed = placeErrors({ error: saved.error, errors: saved.errors }, FIELDS)
        // The form allows the switch, so pos-api judged a stored product that changed elsewhere: say that.
        if (placed.byField.storefront && !storefrontLock) {
          // g70d-01: the switch sits far down a phone's form; bring it into view and say it in the error sheet too,
          // so a refused save is never silent.
          setErrors({ ...placed.byField, storefront: STALE_TEXT })
          storefrontRef.current?.scrollIntoView({ block: 'center' })
          showError(STALE_TEXT, { action: 'menyimpan produk', title: 'Produk belum disimpan' }, () => ({
            what: STALE_TEXT,
            todo: 'Muat ulang halaman, lalu simpan lagi.',
            code: 'STOREFRONT_STALE',
            primary: 'none',
            closeLabel: 'Tutup',
          }))
          return
        }
        setErrors(placed.byField)
        if (placed.formError) setError(placed.formError)
        // L7-05: the server's field messages (SKU or barcode of another product, a6-11) go under their fields only.
        if (firstFieldMessage(placed.byField, FIELD_ORDER, FIELD_LABELS) && !placed.formError && !placed.byField.type)
          return focusFirstInvalid()
        showError(saved, verb)
        return
      }
      const id = product?.id ?? saved.id
      if (!id) return fail({ error: GENERIC_ERROR, status: 500 })
      const problems: string[] = []
      const qty = Number(plainNumber(form.stock) || '0')
      if (!product && isStockedType(form.type) && qty > 0) {
        const r = await recordOpeningStock({ data: { productId: id, qty } })
        if (r.error) problems.push(`Stok awal belum tercatat: ${r.error}`)
      }
      for (const file of files) {
        const body = new FormData()
        body.set('productId', id)
        body.set('file', file)
        const r = await uploadImage({ data: body })
        if (r.error) problems.push(`${file.name}: ${r.error}`)
      }
      const newlyShown = input.storefront === true && !product?.storefront
      notifySuccess(
        newlyShown
          ? SAVED_TOAST
          : product
          ? `Produk ${input.name} disimpan`
          : createdToast(input.name, { active: form.isActive, sellsWithoutStock: input.type === 'non_stock' && form.type === 'product' }),
      )
      if (problems.length)
        showError(
          { error: problems.join(' ') },
          { action: 'mencatat stok awal atau gambar', fallback: 'Produk tersimpan, tetapi stok awal atau gambar belum tercatat.' },
        )
      // Saved, but a unit costs more than buying loose at the best price: the server says so, the owner decides.
      for (const w of saved.warnings ?? []) toast(w.message, { variant: 'warning' })
      if (again) {
        setForm(blank)
        setFiles([])
      } else await navigate({ to: '/catalog/products/$id', params: { id } })
    } catch (err) {
      // One message: the error sheet says what happened (no signal, or the server out of reach); no line under it too.
      showError(err, verb)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-6">
      <Panel className="grid gap-5 p-6 md:grid-cols-2">
        <div className="flex flex-col gap-3 md:col-span-2">
          <Upload
            label="Gambar produk"
            accept="image/*"
            multiple
            filled={files.length > 0}
            onFilesChange={async (picked) => {
              // a6-10: a phone photo is often over 2 MB; it is shrunk here before the 2 MB check.
              const { accepted, refused } = splitImages(await Promise.all(picked.map(shrinkImage)))
              setFiles((f) => [...f, ...accepted])
              setErrors(({ file: _gone, ...rest }) => (refused.length ? { ...rest, file: IMAGE_ERROR } : rest))
            }}
            helperText="Foto dari kamera atau galeri. Foto besar diperkecil otomatis."
            browseLabel="Pilih"
            error={errors.file}
          >
            {files.length ? `${files.length} gambar siap diunggah` : 'Tarik gambar ke sini atau pilih dari perangkat'}
          </Upload>
          {(files.length > 0 || (product?.images?.length ?? 0) > 0) && (
            <ul className="flex flex-wrap gap-3">
              {product?.images?.map((img) => (
                <Thumb
                  key={img.id}
                  src={`/catalog/products/${product.id}/gambar/${img.id}`}
                  label="Hapus gambar"
                  onRemove={() =>
                    confirm.ask('Hapus gambar ini?', async () => {
                      const r = await deleteImage({ data: { productId: product.id, imageId: img.id } })
                      if (r.error) return r
                      notifySuccess('Gambar dihapus')
                      await router.invalidate()
                    }, { action: 'menghapus gambar' })
                  }
                />
              ))}
              {files.map((f, i) => (
                <Thumb
                  key={`${f.name}-${i}`}
                  src={URL.createObjectURL(f)}
                  label={`Batalkan ${f.name}`}
                  onRemove={() => setFiles((all) => all.filter((_, j) => j !== i))}
                />
              ))}
            </ul>
          )}
        </div>

        <div className="md:col-span-2">
          <TextField
            label="Nama"
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="Contoh: Es Teh Manis"
            maxLength={120}
            required
            error={errors.name}
          />
        </div>

        <fieldset className="flex flex-col gap-2 md:col-span-2">
          <legend className="mb-2 text-sm font-medium text-default-primary">Barcode</legend>
          {form.barcodes.map((code, i) => (
            <div key={i} className="flex items-center gap-2">
              <TextField
                aria-label={`Barcode ${i + 1}`}
                value={code}
                onChange={(e) => {
                  set(
                    'barcodes',
                    form.barcodes.map((b, j) => (j === i ? e.target.value.replace(/\s/g, '') : b)),
                  )
                  setErrors(({ [`barcodes.${i}`]: _gone, ...rest }) => rest)
                }}
                maxLength={64}
                className="flex-1"
                error={errors[`barcodes.${i}`] ?? (i === 0 ? errors.barcodes : undefined)}
              />
              {canShowScan(scanSupport) && (
                <Button
                  type="outline"
                  color="light"
                  iconOnly
                  aria-label={`Scan barcode ${i + 1}`}
                  onClick={() => {
                    primeBeep()
                    setScanRow(i)
                  }}
                >
                  <Icon name="camera" size="sm" />
                </Button>
              )}
              <Button
                type="text"
                color="danger"
                iconOnly
                aria-label={`Hapus barcode ${i + 1}`}
                onClick={() => {
                  set('barcodes', form.barcodes.filter((_, j) => j !== i))
                  setErrors((all) => Object.fromEntries(Object.entries(all).filter(([k]) => !k.startsWith('barcodes'))))
                }}
              >
                <Icon name="x" className="size-4" aria-hidden />
              </Button>
            </div>
          ))}
          <ActionRow align="start">
            <Button
              type="outline"
              color="light"
              width="auto"
              onClick={() => set('barcodes', [...form.barcodes, ''])}
            >
              <Icon name="plus" className="size-4" aria-hidden /> Tambah barcode
            </Button>
            {canShowScan(scanSupport) && (
              <Button
                type="outline"
                color="light"
                width="auto"
                onClick={() => {
                  // A new empty row, scanned into at once.
                  primeBeep()
                  set('barcodes', [...form.barcodes, ''])
                  setScanRow(form.barcodes.length)
                }}
              >
                <Icon name="camera" size="sm" /> Scan barcode
              </Button>
            )}
          </ActionRow>
          <BarcodeScanSheet
            open={scanRow !== null}
            closeOnOk
            title="Scan barcode"
            onClose={() => setScanRow(null)}
            onCode={async (code): Promise<ScanResult> => {
              const row = scanRow
              const holder = await findBarcodeHolder({ data: code })
              // The product being edited holding its own code is not a clash.
              const other = holder && holder.id !== product?.id ? holder.name : null
              const r = fieldScanResult(
                code,
                form.barcodes.filter((_, j) => j !== row),
                other,
              )
              if (r.kind === 'ok' && row !== null) {
                setForm((f) => ({ ...f, barcodes: f.barcodes.map((b, j) => (j === row ? normalizeCode(code) : b)) }))
                setErrors(({ [`barcodes.${row}`]: _gone, ...rest }) => rest)
              }
              return r
            }}
          />
        </fieldset>

        <div className="flex flex-col gap-1">
          <TextField
            label="SKU"
            value={form.sku}
            onChange={(e) => set('sku', e.target.value.replace(/\s/g, ''))}
            maxLength={64}
            required={Boolean(product)}
            error={errors.sku}
          />
          {!product && <span className="text-xs text-default-secondary">Kosongkan agar dibuat otomatis.</span>}
        </div>
        <SearchPicker
          label="Kategori"
          noun="kategori"
          initial={categories.first}
          lead={autoCategory}
          known={knownCategory}
          search={(q) => searchCategories({ data: q })}
          value={form.categoryId}
          onPick={(c) => set('categoryId', c.id)}
          error={errors.categoryId}
        />
        <Link to="/catalog/categories" className="-mt-2 inline-flex min-h-11 items-center self-start text-sm font-semibold text-default-brand hover:underline">
          Buat kategori
        </Link>

        {!product && (
          <TextField
            label="Stok awal"
            inputMode="numeric"
            value={form.stock}
            onChange={(e) => set('stock', e.target.value)}
            disabled={!isStockedType(form.type)}
            placeholder={isStockedType(form.type) ? 'Boleh kosong' : 'Tidak memakai stok'}
            error={errors.stock}
          />
        )}
        {!product && form.type === 'product' && (
          <p className="-mt-2 text-sm text-default-secondary md:col-span-2">
            {form.stock.trim() === ''
              ? 'Stok kosong: produk tetap bisa dijual, stoknya tidak dihitung. Isi angka kalau mau stoknya dihitung.'
              : 'Stok dihitung. Kalau stok 0, produk tampil “Habis” dan tidak bisa dijual.'}
          </p>
        )}
        <div className="flex flex-col gap-2">
          <TextField
            label="Batas stok menipis"
            inputMode="numeric"
            value={form.lowStockThreshold}
            onChange={(e) => set('lowStockThreshold', e.target.value)}
            disabled={!isStockedType(form.type)}
            placeholder="5"
            error={errors.lowStockThreshold}
          />
          {/* a6-19: the number is in the base unit, which matters for goods counted in grams or sold by the dus. */}
          {isStockedType(form.type) && (
            <p className="text-sm text-default-secondary">
              Dalam {form.unit.trim() || 'satuan dasar'}. Tanda "menipis" muncul bila stok sama atau di bawah angka ini.
            </p>
          )}
        </div>
        <TextField
          label="Satuan"
          value={form.unit}
          onChange={(e) => set('unit', e.target.value)}
          maxLength={20}
          required
          error={errors.unit}
        />

        {isBundle ? (
          // Design 77: a paket's cost is its items' (pos-api costs each sale from what it draws).
          <p className="self-center text-sm text-default-secondary">Modal paket dihitung dari isinya setiap kali terjual.</p>
        ) : (
        <div className="flex flex-col gap-2">
          <TextField
            label="Harga modal"
            prefix="Rp"
            inputMode="text"
            value={form.costPrice}
            onChange={(e) => set('costPrice', formatMoneyInput(e.target.value, form.costPrice))}
            placeholder="Boleh kosong dulu"
            error={errors.costPrice ?? moneyTextError(form.costPrice)}
          />
          <MoneyPreview value={form.costPrice} />
          {/* a6-20: what "modal" means, and a calculator for goods bought by the dus (a7-16 for ingredients). */}
          <p className="text-sm text-default-secondary">Modal = harga beli per {form.unit.trim() || 'satuan'}.</p>
          <PackCostHelper unit={form.unit} onUse={(n) => set('costPrice', formatMoneyInput(String(n)))} />
        </div>
        )}
        {hasSellingPrice(form.type) ? (
          <div className="flex flex-col gap-2">
            <TextField
              label="Harga jual"
              prefix="Rp"
              inputMode="text"
              value={form.sellingPrice}
              onChange={(e) => set('sellingPrice', formatMoneyInput(e.target.value, form.sellingPrice))}
              placeholder="5000"
              required
              error={errors.sellingPrice ?? moneyTextError(form.sellingPrice)}
            />
            <MoneyPreview value={form.sellingPrice} />
            {belowCost && (
              <Alert variant="warning" size="small" role="status">
                {belowCost}
              </Alert>
            )}
            {showsOjol && (
              <>
                <TextField
                  label="Harga ojol"
                  prefix="Rp"
                  inputMode="text"
                  value={form.ojolPrice}
                  onChange={(e) => set('ojolPrice', formatMoneyInput(e.target.value, form.ojolPrice))}
                  placeholder="Kosong = harga jual biasa"
                  error={errors.ojolPrice ?? moneyTextError(form.ojolPrice)}
                />
                <MoneyPreview value={form.ojolPrice} />
                <p className="text-sm text-default-secondary">Dipakai untuk pesanan GoFood, GrabFood, dan ShopeeFood.</p>
              </>
            )}
          </div>
        ) : (
          // a7-16: an ingredient is used in recipes, not sold, so it has no selling price to fill in.
          <p className="self-center text-sm text-default-secondary">
            Bahan baku tidak dijual di kasir, jadi tidak perlu harga jual. Isi harga modalnya saja.
          </p>
        )}

        <div className="flex flex-col gap-2">
          <Select
            label="Jenis"
            options={typeOptions}
            value={form.type}
            onValueChange={(v) => set('type', v as ProductType)}
          />
          <p className="text-sm text-default-secondary">{TYPE_HELP[form.type]}</p>
        </div>
        <div className="flex items-end pb-3">
          <CheckBox
            label="Aktif (tampil di kasir)"
            checked={form.isActive}
            onChange={(e) => set('isActive', e.target.checked)}
          />
        </div>
        <div ref={storefrontRef} className="flex flex-col gap-2 md:col-span-2">
          <Switch
            label="Tampilkan di Etalase"
            checked={form.storefront && !storefrontLock}
            disabled={storefrontLock !== null}
            onCheckedChange={(on) => set('storefront', on)}
          />
          <p className="text-sm text-default-secondary">
            {storefrontLock ? LOCK_TEXT[storefrontLock] : form.storefront ? 'Siap tampil saat Etalase aktif.' : ETALASE_TEXT}
          </p>
          {errors.storefront && (
            <p className="text-sm text-default-error" role="alert">
              {errors.storefront}
            </p>
          )}
          {form.storefront && !storefrontLock && (
            <>
              {files.length === 0 && (product?.images?.length ?? 0) === 0 && (
                <p className="text-sm text-default-secondary">Belum ada foto. Produk dengan foto lebih menarik bagi pembeli.</p>
              )}
              {seesCost && belowCost && (
                <Alert variant="warning" size="small" role="status">
                  Harga jual di bawah modal. Produk tetap bisa siap tampil di Etalase.
                </Alert>
              )}
            </>
          )}
          <Alert variant="info" size="small">
            {NOT_LIVE_TEXT} {NEVER_TEXT}
          </Alert>
        </div>
      </Panel>

      {!isBundle && (
      <UnitsEditor
        baseUnit={form.unit}
        sellingPrice={form.sellingPrice}
        rows={form.units}
        errors={errors}
        onChange={(rows, i) => {
          set('units', rows)
          setErrors((all) => clearRowErrors(all, 'units', i))
        }}
      />
      )}
      {hasSellingPrice(form.type) && !isBundle && (
        <TiersEditor
          baseUnit={form.unit}
          rows={form.priceTiers}
          errors={errors}
          onChange={(rows, i) => {
            set('priceTiers', rows)
            setErrors((all) => clearRowErrors(all, 'priceTiers', i))
          }}
        />
      )}

      {error && <Alert variant="danger">{error}</Alert>}
      <OfflineSaveNote what={product ? 'Perubahan produk' : 'Produk baru'} />

      <ActionRow>
        <Button asChild type="outline" color="light" size="small" width="auto">
          <Link to={product ? '/catalog/products/$id' : '/catalog/products'} params={{ id: product?.id ?? '' }}>
            Batal
          </Link>
        </Button>
        {!product && (
          <Button
            type="outline"
            color="light"
            size="small"
            width="auto"
            disabled={busy}
            onClick={(e) => void submit(e as unknown as FormEvent, true)}
          >
            Simpan & buat lagi
          </Button>
        )}
        <Button htmlType="submit" type="primary" color="primary" size="small" width="auto" isLoading={busy}>
          {product ? 'Simpan perubahan' : 'Simpan'}
        </Button>
      </ActionRow>
      {confirm.dialog}
    </form>
  )
}

/** UMK-1985 "Satuan lain": a pack of the base unit with its own fixed price (1 dus = 24 pcs). */
function UnitsEditor({
  baseUnit,
  sellingPrice,
  rows,
  errors,
  onChange,
}: {
  baseUnit: string
  sellingPrice: string
  rows: UnitRow[]
  errors: Errors
  onChange: (rows: UnitRow[], changedRow?: number) => void
}) {
  const patch = (i: number, p: Partial<UnitRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)), i)
  return (
    <Panel className="flex flex-col gap-4 p-6">
      <div>
        <h2 className="text-base font-semibold text-default-primary">Satuan lain</h2>
        <p className="text-sm text-default-secondary">
          Jual juga per kemasan, misalnya dus. Stok tetap dihitung dalam {baseUnit.trim() || 'satuan dasar'}.
        </p>
      </div>
      {errors.units && <Alert variant="danger" size="small">{errors.units}</Alert>}
      {rows.length === 0 && <p className="text-sm text-default-secondary">Belum ada satuan lain.</p>}
      {rows.map((r, i) => {
        const hint = unitHint(r, baseUnit, sellingPrice)
        return (
          <fieldset key={i} className="grid gap-3 rounded-lg border border-border-light p-4 lg:grid-cols-3">
            <legend className="px-1 text-sm font-medium text-default-primary">Satuan {i + 1}</legend>
            <TextField
              label="Nama satuan"
              value={r.name}
              onChange={(e) => patch(i, { name: e.target.value })}
              placeholder="Contoh: Dus"
              maxLength={20}
              required
              error={errors[`units.${i}.name`]}
            />
            <TextField
              label={`Isi (${baseUnit.trim() || 'satuan dasar'})`}
              inputMode="numeric"
              value={r.unitQty}
              onChange={(e) => patch(i, { unitQty: e.target.value })}
              placeholder="24"
              required
              error={errors[`units.${i}.unitQty`]}
            />
            <TextField
              label="Harga per satuan"
              prefix="Rp"
              inputMode="text"
              value={r.price}
              onChange={(e) => patch(i, { price: formatMoneyInput(e.target.value, r.price) })}
              placeholder="78000"
              required
              error={errors[`units.${i}.price`] ?? moneyTextError(r.price)}
            />
            <MoneyPreview value={r.price} />
            <div className="flex items-center justify-between gap-2 lg:col-span-3">
              <span className="text-xs text-default-secondary">{hint}</span>
              <Button
                type="text"
                color="danger"
                size="small"
                width="auto"
                onClick={() => onChange(rows.filter((_, j) => j !== i))}
              >
                Hapus
              </Button>
            </div>
          </fieldset>
        )
      })}
      <Button
        type="outline"
        color="light"
        size="small"
        width="auto"
        className="min-h-11 self-start"
        disabled={rows.length >= MAX_UNITS}
        onClick={() => onChange([...rows, blankUnit()])}
      >
        <Icon name="plus" className="size-4" aria-hidden /> Tambah satuan
      </Button>
    </Panel>
  )
}

/** UMK-1985 "Harga grosir": the base unit's price per unit once the cart holds at least `minQty` of the product. */
function TiersEditor({
  baseUnit,
  rows,
  errors,
  onChange,
}: {
  baseUnit: string
  rows: TierRow[]
  errors: Errors
  onChange: (rows: TierRow[], changedRow?: number) => void
}) {
  const unit = baseUnit.trim() || 'satuan dasar'
  const patch = (i: number, p: Partial<TierRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)), i)
  return (
    <Panel className="flex flex-col gap-4 p-6">
      <div>
        <h2 className="text-base font-semibold text-default-primary">Harga grosir per {unit}</h2>
        <p className="text-sm text-default-secondary">
          Harga turun saat jumlah di keranjang (dihitung dalam {unit}) mencapai batas. Urutkan dari jumlah terkecil;
          harga makin murah.
        </p>
      </div>
      {errors.priceTiers && <Alert variant="danger" size="small">{errors.priceTiers}</Alert>}
      {rows.length === 0 && <p className="text-sm text-default-secondary">Belum ada harga grosir.</p>}
      {rows.map((r, i) => (
        <div key={i} className="grid items-start gap-3 md:grid-cols-[1fr_1fr_auto]">
          <TextField
            label={`Beli mulai (${unit})`}
            inputMode="numeric"
            value={r.minQty}
            onChange={(e) => patch(i, { minQty: e.target.value })}
            placeholder="12"
            required
            error={errors[`priceTiers.${i}.minQty`]}
          />
          <TextField
            label={`Harga per ${unit}`}
            prefix="Rp"
            inputMode="text"
            value={r.price}
            onChange={(e) => patch(i, { price: formatMoneyInput(e.target.value, r.price) })}
            placeholder="3300"
            required
            error={errors[`priceTiers.${i}.price`] ?? moneyTextError(r.price)}
          />
          <MoneyPreview value={r.price} />
          <Button
            type="text"
            color="danger"
            size="small"
            width="auto"
            className="md:mt-7"
            onClick={() => onChange(rows.filter((_, j) => j !== i))}
          >
            Hapus
          </Button>
        </div>
      ))}
      <Button
        type="outline"
        color="light"
        size="small"
        width="auto"
        className="min-h-11 self-start"
        disabled={rows.length >= MAX_TIERS}
        onClick={() => onChange([...rows, blankTier()])}
      >
        <Icon name="plus" className="size-4" aria-hidden /> Tambah harga grosir
      </Button>
    </Panel>
  )
}

function Thumb({ src, label, onRemove }: { src: string; label: string; onRemove: () => void }) {
  return (
    <li className="relative size-24 overflow-hidden rounded-lg border border-border-light bg-default-secondary">
      <img src={src} alt="" className="size-full object-cover" />
      <button
        type="button"
        aria-label={label}
        onClick={onRemove}
        className="absolute top-1 right-1 rounded-full bg-default-primary p-1 text-default-error shadow"
      >
        <Icon name="x" className="size-3" aria-hidden />
      </button>
    </li>
  )
}
