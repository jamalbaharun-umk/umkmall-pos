import { Button, Dialog, Select, TextField } from '@umkmall/ui/primitives'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { MoneyPreview } from '@/components/money-shortcuts'
import { Empty, NoAccess, Page, PageError, PageLoading, Panel, RequiredLabel, rupiah } from '@/components/page'
import { useCan } from '@/components/shell'
import { notifySuccess, showError } from '@/lib/feedback'
import { formatMoneyInput, moneyTextError, readMoney } from '@/lib/money-input'
import { createVariantGroup, loadCategory, loadCategoryChoices, searchCategories, type Category, type CategoryChoices } from '../../-api'
import { SearchPicker } from '@/components/search-picker'
import {
  clearDraft,
  combos,
  countLine,
  fillAll,
  loadDraft,
  newDraft,
  optionErrors,
  requestBody,
  rowOf,
  saveDraft,
  type Draft,
  type OptionErrors,
  type Row,
} from '../-variants'
import { OptionChips, VariantRowButton } from './-parts'

type Seed = { name?: string; categoryId?: string; price?: string }

export const Route = createFileRoute('/catalog/products/varian/')({
  validateSearch: (s: Record<string, unknown>): Seed => ({
    name: typeof s.name === 'string' ? s.name.slice(0, 80) : undefined,
    categoryId: typeof s.categoryId === 'string' ? s.categoryId : undefined,
    price: typeof s.price === 'string' ? s.price.slice(0, 24) : undefined,
  }),
  loaderDeps: ({ search }) => ({ categoryId: search.categoryId }),
  // The category the address names is named even when it is not among the first 20 (design 71 rule 6).
  loader: ({ deps }) => loadCategoryChoices({ data: { selected: deps.categoryId } }),
  pendingComponent: PageLoading,
  errorComponent: PageError,
  component: VariantWizard,
})

/** UMK-2163 design 65: options as chips, then every combination's price and stock, then one "Simpan semua". */
function VariantWizard() {
  const categories = Route.useLoaderData()
  const seed = Route.useSearch()
  const canEdit = useCan('catalog.manage')
  const [draft, setDraft] = useState<Draft | null>(null)

  // The draft lives on this device (design 65 screen 7), read after mount: the server render has no storage.
  useEffect(() => {
    const seeded = seed.name || seed.categoryId
    setDraft((!seeded && loadDraft()) || newDraft(crypto.randomUUID(), seed))
  }, [seed])
  useEffect(() => {
    if (draft) saveDraft(draft)
  }, [draft])

  const crumbs = [{ label: 'Produk', to: '/catalog/products' }, { label: 'Produk varian' }]
  if (!canEdit)
    return (
      <Page title="Produk varian" crumbs={crumbs}>
        <NoAccess permission="Mengelola produk, kategori dan profil toko" />
      </Page>
    )
  if (categories.total === 0)
    return (
      <Page title="Produk varian" crumbs={crumbs}>
        <Panel>
          <Empty kind="box"
            title="Belum ada kategori"
            action={
              <Button asChild type="primary" color="primary" size="small" width="auto">
                <Link to="/catalog/categories">Buat kategori</Link>
              </Button>
            }
          >
            Setiap produk masuk satu kategori. Buat kategori dulu, misalnya “Pakaian”.
          </Empty>
        </Panel>
      </Page>
    )
  if (!draft) return <PageLoading />
  return (
    <Page title={draft.step === 'options' ? 'Opsi varian' : 'Isi harga dan stok'} crumbs={crumbs}>
      {draft.step === 'options' ? (
        <OptionsStep draft={draft} setDraft={setDraft} categories={categories} />
      ) : (
        <PricesStep draft={draft} setDraft={setDraft} />
      )}
    </Page>
  )
}

function OptionsStep({
  draft,
  setDraft,
  categories,
}: {
  draft: Draft
  setDraft: (d: Draft) => void
  categories: CategoryChoices
}) {
  const [errors, setErrors] = useState<OptionErrors>({})
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft({ ...draft, [k]: v })
  // A draft kept on this device can hold a category outside the first 20: name it by id.
  const [restored, setRestored] = useState<Category | null>(null)
  const id = draft.categoryId
  const listed = !id || categories.selected?.id === id || categories.first.some((c) => c.id === id) || restored?.id === id
  useEffect(() => {
    if (listed) return
    let live = true
    void loadCategory({ data: id }).then((c) => live && setRestored(c))
    return () => {
      live = false
    }
  }, [id, listed])
  const known = useMemo(
    () => [categories.selected, restored].filter((c): c is Category => !!c),
    [categories.selected, restored],
  )
  const next = () => {
    const e = optionErrors(draft)
    setErrors(e)
    if (Object.keys(e).length === 0) setDraft({ ...draft, step: 'prices' })
  }
  return (
    <Panel className="flex flex-col gap-5 p-4 sm:p-6">
      <div className="grid gap-4 md:grid-cols-2">
        <TextField
          label={<RequiredLabel>Nama produk</RequiredLabel>}
          maxLength={80}
          value={draft.name}
          placeholder="Kaos Polos"
          onChange={(e) => set('name', e.target.value)}
          error={errors.name}
        />
        <SearchPicker
          label={<RequiredLabel>Kategori</RequiredLabel>}
          noun="kategori"
          initial={categories.first}
          known={known}
          search={(q) => searchCategories({ data: q })}
          value={draft.categoryId}
          onPick={(c) => set('categoryId', c.id)}
          error={errors.categoryId}
        />
        <div className="flex flex-col gap-1">
          <TextField
            label="Harga modal per barang (opsional)"
            prefix="Rp"
            inputMode="text"
            value={draft.cost}
            placeholder="Belum diisi"
            onChange={(e) => set('cost', formatMoneyInput(e.target.value, draft.cost))}
            error={errors.cost ?? moneyTextError(draft.cost)}
          />
          <MoneyPreview value={draft.cost} />
        </div>
      </div>
      <OptionChips label="Ukuran" placeholder="Ketik ukuran, misalnya XL" list={draft.sizes} onChange={(l) => set('sizes', l)} />
      <OptionChips label="Warna" placeholder="Ketik warna, misalnya Hitam" list={draft.colors} onChange={(l) => set('colors', l)} />
      {errors.sizes && (
        <p role="alert" className="text-sm text-default-danger">
          {errors.sizes}
        </p>
      )}
      <p className="font-semibold text-default-primary" aria-live="polite">
        {countLine(draft.sizes, draft.colors)}
      </p>
      <ActionRow>
        <Button asChild type="outline" color="light" width="auto">
          <Link to="/catalog/products">Batal</Link>
        </Button>
        <Button width="auto" onClick={next}>
          Lanjut
        </Button>
      </ActionRow>
    </Panel>
  )
}

function PricesStep({ draft, setDraft }: { draft: Draft; setDraft: (d: Draft) => void }) {
  const navigate = useNavigate()
  const all = rowOf(draft, '*')
  const [price, setPrice] = useState(all.price)
  const [stock, setStock] = useState(all.stock)
  const [editing, setEditing] = useState<string>()
  const [problem, setProblem] = useState<string>()
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const list = combos(draft.sizes, draft.colors)

  async function save() {
    if (sending.current) return
    const r = requestBody(draft)
    if (!r.ok) {
      setProblem(r.error)
      return
    }
    setProblem(undefined)
    sending.current = true
    setBusy(true)
    try {
      const res = await createVariantGroup({ data: r.body })
      if (!res.ok) {
        showError(res, {
          action: 'membuat varian',
          retry: () => void save(),
          fallback: 'Draf varian Anda tersimpan di perangkat ini. Cek sinyal, lalu tekan Simpan semua lagi.',
        })
        return
      }
      clearDraft()
      notifySuccess(`Varian dibuat: ${res.data.variants.length}`)
      await navigate({ to: '/catalog/products/varian/$groupId', params: { groupId: res.data.id } })
    } catch (e) {
      showError(e, {
        action: 'membuat varian',
        retry: () => void save(),
        fallback: 'Draf varian Anda tersimpan di perangkat ini. Cek sinyal, lalu tekan Simpan semua lagi.',
      })
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  const current = list.find((c) => c.key === editing)
  return (
    <Panel className="flex flex-col gap-5 p-4 sm:p-6">
      <p className="text-default-secondary">
        {draft.name} · {countLine(draft.sizes, draft.colors)}
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex items-end gap-2">
          <TextField
            label="Harga semua"
            prefix="Rp"
            inputMode="text"
            value={price}
            placeholder="65.000"
            onChange={(e) => setPrice(formatMoneyInput(e.target.value, price))}
            error={moneyTextError(price)}
          />
          <Button
            width="auto"
            type="outline"
            disabled={!price || !!moneyTextError(price)}
            onClick={() => setDraft(fillAll(draft, 'price', price))}
          >
            Isi semua
          </Button>
        </div>
        <div className="flex items-end gap-2">
          <TextField
            label="Stok semua"
            inputMode="numeric"
            value={stock}
            placeholder="0"
            onChange={(e) => setStock(e.target.value.replace(/\D/g, '').slice(0, 7))}
          />
          <Button width="auto" type="outline" disabled={!stock} onClick={() => setDraft(fillAll(draft, 'stock', stock))}>
            Isi stok semua
          </Button>
        </div>
      </div>
      <ul className="flex flex-col divide-y divide-default-primary rounded-xl border border-default-primary">
        {list.map((c) => {
          const row = rowOf(draft, c.key)
          const p = readMoney(row.price)
          return (
            <li key={c.key}>
              <VariantRowButton
                label={c.label}
                price={p.ok && p.value > 0 ? rupiah(p.value) : 'Isi harga'}
                stock={row.stock ? Number(row.stock) : 0}
                onClick={() => setEditing(c.key)}
              />
            </li>
          )
        })}
      </ul>
      <p className="text-sm text-default-secondary">
        {list.length} kombinasi. Ketuk baris untuk mengubah harga atau stok satu varian.
      </p>
      {problem && (
        <p role="alert" className="text-sm text-default-danger">
          {problem}
        </p>
      )}
      <ActionRow>
        <Button width="auto" type="outline" color="light" disabled={busy} onClick={() => setDraft({ ...draft, step: 'options' })}>
          Kembali
        </Button>
        <Button width="auto" disabled={busy} onClick={() => void save()}>
          {busy ? 'Menyimpan...' : 'Simpan semua'}
        </Button>
      </ActionRow>
      <RowDialog
        title={current?.label ?? ''}
        open={!!current}
        row={current ? rowOf(draft, current.key) : { price: '', stock: '' }}
        onClose={() => setEditing(undefined)}
        onSave={(row) => {
          if (current) setDraft({ ...draft, rows: { ...draft.rows, [current.key]: row } })
          setEditing(undefined)
        }}
      />
    </Panel>
  )
}

/** "Ubah satu varian" while the draft is not saved yet: kept on the device, nothing sent. */
function RowDialog({
  title,
  open,
  row,
  onClose,
  onSave,
}: {
  title: string
  open: boolean
  row: Row
  onClose: () => void
  onSave: (row: Row) => void
}) {
  const [price, setPrice] = useState(row.price)
  const [stock, setStock] = useState(row.stock)
  useEffect(() => {
    if (!open) return
    setPrice(row.price)
    setStock(row.stock)
  }, [open, row.price, row.stock])
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} centered size="small" title={title}>
      <form
        className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-6"
        onSubmit={(e) => {
          e.preventDefault()
          if (!moneyTextError(price)) onSave({ price, stock })
        }}
      >
        <TextField
          label="Harga"
          prefix="Rp"
          inputMode="text"
          autoFocus
          value={price}
          onChange={(e) => setPrice(formatMoneyInput(e.target.value, price))}
          error={moneyTextError(price)}
        />
        <TextField
          label="Stok"
          inputMode="numeric"
          value={stock}
          placeholder="0"
          onChange={(e) => setStock(e.target.value.replace(/\D/g, '').slice(0, 7))}
        />
        <p className="text-sm text-default-secondary">Stok 0 tampil “Habis” dan tidak bisa dijual.</p>
        <ActionRow>
          <Button width="auto" type="outline" color="light" onClick={onClose}>
            Batal
          </Button>
          <Button width="auto" htmlType="submit">
            Simpan
          </Button>
        </ActionRow>
      </form>
    </Dialog>
  )
}
