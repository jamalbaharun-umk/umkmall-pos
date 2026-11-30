import { Button, Dialog, TextField } from '@umkmall/ui/primitives'
import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { Empty, Page, PageError, PageLoading, Panel, rupiah } from '@/components/page'
import { useCan } from '@/components/shell'
import { notifySuccess, showError } from '@/lib/feedback'
import { formatMoneyInput, moneyTextError, readMoney } from '@/lib/money-input'
import { addVariants, getVariantGroup, updateVariant, type VariantGroup, type VariantRow } from '../../-api'
import { combos, comboLabel, MAX_VARIANTS, takenKeys } from '../-variants'
import { OptionChips, VariantRowButton } from './-parts'

export const Route = createFileRoute('/catalog/products/varian/$groupId')({
  loader: ({ params }) => getVariantGroup({ data: params.groupId }),
  pendingComponent: PageLoading,
  errorComponent: PageError,
  component: ManageVariants,
})

/** UMK-2163 design 65: every combination of one product, each changed on its own; more sizes or colours later. */
function ManageVariants() {
  const group = Route.useLoaderData()
  const canEdit = useCan('catalog.manage')
  const [editing, setEditing] = useState<VariantRow>()
  return (
    <Page title={group.name} crumbs={[{ label: 'Produk', to: '/catalog/products' }, { label: group.name }, { label: 'Varian' }]}>
      <Panel className="flex flex-col gap-3 p-4 sm:p-6">
        <p className="text-default-secondary">
          {group.categoryName} · {group.variants.length} kombinasi
          {canEdit && '. Ketuk baris untuk mengubah harga atau stok satu varian.'}
        </p>
        {canEdit && (
          <p className="text-sm text-default-secondary">
            Tiap varian adalah produk sendiri. Mengganti nama satu varian di halaman produknya tidak mengubah nama
            varian lain.
          </p>
        )}
        {group.variants.length === 0 ? (
          <Empty title="Belum ada varian">Produk ini dijual tanpa ukuran atau warna.</Empty>
        ) : (
          <ul className="flex flex-col divide-y divide-default-primary rounded-xl border border-default-primary">
            {group.variants.map((v) => (
              <li key={v.productId}>
                {canEdit ? (
                  <VariantRowButton
                    label={comboLabel(v.size, v.color)}
                    price={rupiah(v.sellingPrice)}
                    stock={v.stock}
                    inactive={!v.isActive}
                    onClick={() => setEditing(v)}
                  />
                ) : (
                  <Link
                    to="/catalog/products/$id"
                    params={{ id: v.productId }}
                    className="flex min-h-11 items-center justify-between gap-3 px-4 py-3 hover:bg-default-secondary"
                  >
                    <span>{comboLabel(v.size, v.color)}</span>
                    <span className="tabular-nums">
                      {rupiah(v.sellingPrice)}
                      {v.stock !== null && <> · {v.stock === 0 ? 'Habis' : v.stock}</>}
                    </span>
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {canEdit && <AddOptions group={group} />}
      <EditVariant group={group} variant={editing} onClose={() => setEditing(undefined)} />
    </Page>
  )
}

function EditVariant({ group, variant, onClose }: { group: VariantGroup; variant?: VariantRow; onClose: () => void }) {
  const router = useRouter()
  const [price, setPrice] = useState('')
  const [stock, setStock] = useState('')
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  useEffect(() => {
    if (!variant) return
    setPrice(variant.sellingPrice.toLocaleString('id-ID'))
    setStock(variant.stock === null ? '' : String(variant.stock))
  }, [variant])
  if (!variant) return null
  const label = comboLabel(variant.size, variant.color)

  async function save() {
    if (!variant || sending.current) return
    const p = readMoney(price)
    if (!p.ok || p.value <= 0) return
    const body: { sellingPrice?: number; stock?: number } = {}
    if (p.value !== variant.sellingPrice) body.sellingPrice = p.value
    if (variant.stock !== null && stock !== '' && Number(stock) !== variant.stock) body.stock = Number(stock)
    if (!Object.keys(body).length) return onClose()
    sending.current = true
    setBusy(true)
    try {
      const r = await updateVariant({ data: { groupId: group.id, productId: variant.productId, ...body } })
      if (!r.ok) {
        showError(r, { action: `menyimpan ${label}`, retry: () => void save() })
        return
      }
      notifySuccess(`${label} disimpan`)
      onClose()
      await router.invalidate()
    } catch (e) {
      showError(e, { action: `menyimpan ${label}`, retry: () => void save() })
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  const read = readMoney(price)
  const priceError = read.ok ? (read.value === 0 ? 'Isi harga jual' : undefined) : read.error
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()} centered size="small" title={label}>
      <form
        className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-6"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <TextField
          label="Harga"
          prefix="Rp"
          inputMode="text"
          autoFocus
          value={price}
          onChange={(e) => setPrice(formatMoneyInput(e.target.value, price))}
          error={priceError}
        />
        {variant.stock !== null && (
          <>
            <TextField
              label="Stok"
              inputMode="numeric"
              value={stock}
              onChange={(e) => setStock(e.target.value.replace(/\D/g, '').slice(0, 7))}
            />
            <p className="text-sm text-default-secondary">
              Stok 0 tampil “Habis” dan tidak bisa dijual. Stok yang diubah di sini dicatat sebagai hasil hitung stok.
            </p>
          </>
        )}
        <ActionRow>
          <Button width="auto" type="outline" color="light" onClick={onClose} disabled={busy}>
            Batal
          </Button>
          <Button width="auto" htmlType="submit" disabled={busy || !!priceError}>
            {busy ? 'Menyimpan...' : 'Simpan'}
          </Button>
        </ActionRow>
      </form>
    </Dialog>
  )
}

/** New sizes and/or colours: only the new combinations are made, all at one price and stock (each changed later). */
function AddOptions({ group }: { group: VariantGroup }) {
  const router = useRouter()
  const [sizes, setSizes] = useState<string[]>([])
  const [colors, setColors] = useState<string[]>([])
  const [price, setPrice] = useState('')
  const [stock, setStock] = useState('')
  const [problem, setProblem] = useState<string>()
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const taken = takenKeys(group)
  const allSizes = [...group.sizes, ...sizes]
  const allColors = [...group.colors, ...colors]
  const fresh = combos(allSizes, allColors).filter((c) => !taken.has(c.key))

  async function add() {
    if (sending.current || !fresh.length) return
    const p = readMoney(price)
    if (!p.ok || p.value <= 0) return setProblem('Isi harga jual untuk kombinasi baru')
    if (combos(allSizes, allColors).length > MAX_VARIANTS) return setProblem(`Maksimal ${MAX_VARIANTS} kombinasi`)
    setProblem(undefined)
    sending.current = true
    setBusy(true)
    try {
      const r = await addVariants({
        data: {
          groupId: group.id,
          body: {
            sizes,
            colors,
            variants: fresh.map((c) => ({
              ...(c.size !== undefined && { size: c.size }),
              ...(c.color !== undefined && { color: c.color }),
              sellingPrice: p.value,
              stock: Number(stock || 0),
            })),
          },
        },
      })
      if (!r.ok) {
        showError(r, { action: 'menambah varian', retry: () => void add() })
        return
      }
      notifySuccess(`Varian ditambah: ${fresh.length} produk`)
      setSizes([])
      setColors([])
      await router.invalidate()
    } catch (e) {
      showError(e, { action: 'menambah varian', retry: () => void add() })
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  return (
    <Panel className="flex flex-col gap-5 p-4 sm:p-6">
      <h2 className="text-lg font-semibold text-default-primary">Tambah ukuran atau warna</h2>
      {group.sizes.length > 0 && (
        <OptionChips label="Ukuran" placeholder="Ketik ukuran baru" locked={group.sizes} list={sizes} onChange={setSizes} />
      )}
      {group.colors.length > 0 && (
        <OptionChips label="Warna" placeholder="Ketik warna baru" locked={group.colors} list={colors} onChange={setColors} />
      )}
      {fresh.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            label="Harga kombinasi baru"
            prefix="Rp"
            inputMode="text"
            value={price}
            onChange={(e) => setPrice(formatMoneyInput(e.target.value, price))}
            error={moneyTextError(price)}
          />
          {group.variants[0]?.stock !== null && (
            <TextField
              label="Stok tiap kombinasi baru"
              inputMode="numeric"
              value={stock}
              placeholder="0"
              onChange={(e) => setStock(e.target.value.replace(/\D/g, '').slice(0, 7))}
            />
          )}
        </div>
      )}
      {problem && (
        <p role="alert" className="text-sm text-default-danger">
          {problem}
        </p>
      )}
      <ActionRow>
        <Button width="auto" disabled={busy || fresh.length === 0} onClick={() => void add()}>
          {fresh.length ? `Tambah ${fresh.length} kombinasi` : 'Tambah kombinasi'}
        </Button>
      </ActionRow>
    </Panel>
  )
}
