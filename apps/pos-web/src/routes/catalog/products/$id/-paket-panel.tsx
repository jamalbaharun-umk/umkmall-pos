import { Alert, Button, Dialog, Icon, Skeleton, TextField } from '@lapak/ui/primitives'
import { useEffect, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { useConfirm } from '@/components/confirm'
import { Panel } from '@/components/page'
import { SearchPicker } from '@/components/search-picker'
import { notifySuccess, showError } from '@/lib/feedback'
import { formatMoneyInput } from '@/lib/money-input'
import { loadBundleItems } from '../../../kasir/-till-resto-api'
import { searchPickerProducts, type PickerProduct } from '../../../resep/-api'
import type { Product } from '../../-api'
import { groupsOfProduct, MAX_GROUPS_PER_PRODUCT, type OptionGroups } from '../-menu-groups'
import { loadOptionGroups, saveBundleItems, saveOptionGroup, setProductGroups } from '../-menu-groups-api'
import {
  emptySlot,
  isSlot,
  itemsInput,
  MAX_BUNDLE_ITEMS,
  MAX_SLOT_CHOICES,
  slotFormOf,
  slotInput,
  slotSummary,
  type ItemRow,
  type SlotForm,
} from '../-paket'

const SAVED = 'Paket disimpan'
const FAILED = { action: 'menyimpan paket', title: 'Paket belum bisa disimpan' }

/** Menu items a paket may hold: anything sold at the till except a paket and the paket itself. */
async function menuItems(q: string, self: string): Promise<PickerProduct[]> {
  const found = await searchPickerProducts({ data: { q, kind: 'sale' } }).catch(() => [] as PickerProduct[])
  return found.filter((p) => p.id !== self && p.type !== 'bundle')
}

/**
 * UMK-2385 design 77 screen 1: "Isi tetap" (the items every paket holds) and "Pilihan (slot)" (one menu item the
 * cashier picks, an extra price allowed). Stock and cost come from what is drawn at each sale.
 */
export function PaketPanel({ product, canEdit }: { product: Product; canEdit: boolean }) {
  const [state, setState] = useState<{ rows: ItemRow[]; all: OptionGroups } | 'loading' | 'error'>('loading')
  const [rows, setRows] = useState<ItemRow[]>([])
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<{ id?: string; form: SlotForm } | null>(null)
  // The first page of menu items, shown when a picker opens before anything is typed.
  const [menu, setMenu] = useState<PickerProduct[]>([])
  const confirm = useConfirm()

  const load = async () => {
    const [items, groups, first] = await Promise.all([
      loadBundleItems({ data: product.id }),
      loadOptionGroups(),
      menuItems('', product.id),
    ])
    setMenu(first)
    if (!items || !groups.ok) return setState('error')
    const loaded = items.map((x) => ({ productId: x.productId, name: x.name, qty: String(x.qty) }))
    setRows(loaded)
    setState({ rows: loaded, all: groups.data })
  }
  useEffect(() => {
    void load()
  }, [product.id])

  if (state === 'loading')
    return (
      <Panel className="p-4 sm:p-6">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="mt-3 h-14 w-full" />
      </Panel>
    )
  if (state === 'error')
    return (
      <Panel className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <p>Isi paket belum bisa dimuat.</p>
        <Button type="outline" color="primary" width="auto" onClick={() => void load()}>
          Coba lagi
        </Button>
      </Panel>
    )

  const changed = JSON.stringify(rows) !== JSON.stringify(state.rows)
  const saveItems = async () => {
    const r = itemsInput(rows)
    if (!r.ok) return setRowErrors(r.errors)
    setRowErrors({})
    setBusy(true)
    const res = await saveBundleItems({ data: { productId: product.id, items: r.items } })
    setBusy(false)
    if (!res.ok) {
      if (res.errors) setRowErrors(res.errors)
      return showError(res, FAILED)
    }
    notifySuccess(SAVED)
    await load()
  }

  const slots = groupsOfProduct(state.all, product.id)
  const ids = slots.map((g) => g.id)
  const detach = (id: string, name: string) =>
    confirm.ask(
      `Lepas ${name} dari ${product.name}?`,
      async () => {
        const r = await setProductGroups({ data: { productId: product.id, groupIds: ids.filter((x) => x !== id) } })
        if (!r.ok) return r
        notifySuccess(SAVED)
        await load()
      },
      { label: 'Lepas', action: 'melepas slot' },
    )

  return (
    <Panel className="p-4 sm:p-6">
      <h2 className="text-lg font-semibold">Isi paket</h2>
      <p className="text-sm text-default-secondary">
        Stok dan modal dihitung dari isi yang terjual. Isi masuk ke tiket dapur station kategorinya sendiri.
      </p>

      <section aria-labelledby="isi-tetap" className="mt-4 flex flex-col gap-3">
        <h3 id="isi-tetap" className="font-semibold">
          Isi tetap
        </h3>
        {rows.length === 0 ? (
          <p className="text-sm text-default-secondary">Belum ada isi tetap.</p>
        ) : (
          <ul className="divide-y divide-default-primary rounded-xl border border-default-primary">
            {rows.map((r, i) => (
              <li key={r.productId} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-end sm:justify-between">
                <p className="font-semibold sm:pb-3">{r.name}</p>
                <div className="flex items-end gap-2">
                  <TextField
                    label={`Jumlah ${r.name}`}
                    inputMode="numeric"
                    maxLength={4}
                    className="w-28"
                    value={r.qty}
                    disabled={!canEdit}
                    error={rowErrors[`items.${i}.qty`]}
                    onChange={(e) => setRows((xs) => xs.map((x, j) => (j === i ? { ...x, qty: e.target.value.replace(/\D/g, '') } : x)))}
                  />
                  {canEdit && (
                    <Button
                      type="text"
                      color="light"
                      iconOnly
                      aria-label={`Hapus ${r.name}`}
                      onClick={() => setRows((xs) => xs.filter((_, j) => j !== i))}
                    >
                      <Icon name="trash" size="sm" aria-hidden />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {rowErrors.items && <Alert variant="danger">{rowErrors.items}</Alert>}
        {canEdit && adding && (
          <SearchPicker<PickerProduct>
            label="Tambah isi"
            value=""
            initial={menu}
            noun="menu"
            placeholder="Cari menu"
            search={(q) => menuItems(q, product.id)}
            onPick={(p) => {
              setAdding(false)
              if (!rows.some((x) => x.productId === p.id)) setRows((xs) => [...xs, { productId: p.id, name: p.name, qty: '1' }])
            }}
          />
        )}
        {canEdit && (
          <ActionRow>
            {!adding && rows.length < MAX_BUNDLE_ITEMS && (
              <Button type="outline" color="primary" width="auto" onClick={() => setAdding(true)}>
                Tambah isi
              </Button>
            )}
            <Button width="auto" disabled={!changed} isLoading={busy} onClick={() => void saveItems()}>
              Simpan isi
            </Button>
          </ActionRow>
        )}
      </section>

      <section aria-labelledby="slot" className="mt-6 flex flex-col gap-3">
        <h3 id="slot" className="font-semibold">
          Pilihan (slot)
        </h3>
        {slots.length === 0 ? (
          <p className="text-sm text-default-secondary">Belum ada slot. Contoh: Pilih minuman, kasir memilih satu.</p>
        ) : (
          <ul className="divide-y divide-default-primary rounded-xl border border-default-primary">
            {slots.map((g) => (
              <li key={g.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold">{g.name}</p>
                  <p className="text-sm text-default-secondary">{slotSummary(g)}</p>
                </div>
                {canEdit && (
                  <ActionRow>
                    <Button type="outline" color="light" width="auto" onClick={() => detach(g.id, g.name)}>
                      Lepas
                    </Button>
                    {isSlot(g) && (
                      <Button type="outline" color="primary" width="auto" onClick={() => setEditing({ id: g.id, form: slotFormOf(g) })}>
                        Ubah
                      </Button>
                    )}
                  </ActionRow>
                )}
              </li>
            ))}
          </ul>
        )}
        {canEdit && slots.length < MAX_GROUPS_PER_PRODUCT && (
          <Button type="text" color="primary" width="auto" onClick={() => setEditing({ form: emptySlot() })}>
            <Icon name="plus" size="sm" aria-hidden />
            Tambah slot
          </Button>
        )}
      </section>

      <SlotEditor
        product={product}
        menu={menu}
        editing={editing}
        onClose={() => setEditing(null)}
        onSaved={async (id, isNew) => {
          if (isNew) {
            const r = await setProductGroups({ data: { productId: product.id, groupIds: [...ids, id] } })
            if (!r.ok) {
              showError(r, FAILED)
              await load()
              return
            }
          }
          setEditing(null)
          notifySuccess(SAVED)
          await load()
        }}
      />
      {confirm.dialog}
    </Panel>
  )
}

function SlotEditor({
  product,
  menu,
  editing,
  onClose,
  onSaved,
}: {
  product: Product
  menu: PickerProduct[]
  editing: { id?: string; form: SlotForm } | null
  onClose: () => void
  onSaved: (id: string, isNew: boolean) => Promise<void>
}) {
  const [form, setForm] = useState<SlotForm>(emptySlot())
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (editing) setForm(editing.form)
    setErrors({})
  }, [editing])

  const save = async () => {
    const r = slotInput(form)
    if (!r.ok) return setErrors(r.errors)
    setBusy(true)
    const res = await saveOptionGroup({ data: { id: editing?.id, input: r.input } })
    if (!res.ok) {
      setBusy(false)
      if (res.errors) setErrors(res.errors)
      return showError(res, FAILED)
    }
    await onSaved(res.data.id, !editing?.id)
    setBusy(false)
  }

  return (
    <Dialog
      open={editing !== null}
      onOpenChange={(o) => !o && !busy && onClose()}
      centered
      size="medium"
      title={editing?.id ? `Ubah ${editing.form.name}` : 'Slot baru'}
    >
      <form
        noValidate
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pb-6"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <TextField
          label="Nama slot"
          placeholder="Contoh: Pilih minuman"
          maxLength={60}
          value={form.name}
          error={errors.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          required
        />
        <fieldset className="flex flex-col gap-3">
          <legend className="pb-1 text-sm font-medium text-default-primary">Pilihan menu (kasir memilih satu)</legend>
          {form.choices.map((c, i) => (
            <div key={c.productId} className="flex items-end gap-2">
              <p className="min-w-0 flex-1 pb-3 font-semibold">{c.name}</p>
              <TextField
                label={`Harga tambahan ${c.name}`}
                prefix="Rp"
                inputMode="text"
                className="w-36"
                value={c.price}
                placeholder="0"
                error={errors[`options.${i}.price`]}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    choices: f.choices.map((x, j) => (j === i ? { ...x, price: formatMoneyInput(e.target.value, x.price) } : x)),
                  }))
                }
              />
              <Button
                type="text"
                color="light"
                iconOnly
                aria-label={`Hapus ${c.name}`}
                onClick={() => setForm((f) => ({ ...f, choices: f.choices.filter((_, j) => j !== i) }))}
              >
                <Icon name="trash" size="sm" aria-hidden />
              </Button>
            </div>
          ))}
          {form.choices.length < MAX_SLOT_CHOICES && (
            <SearchPicker<PickerProduct>
              label="Tambah pilihan"
              value=""
              initial={menu}
              noun="menu"
              placeholder="Cari menu"
              search={(q) => menuItems(q, product.id)}
              onPick={(p) =>
                setForm((f) =>
                  f.choices.some((x) => x.productId === p.id)
                    ? f
                    : { ...f, choices: [...f.choices, { productId: p.id, name: p.name, price: '' }] },
                )
              }
            />
          )}
          {errors.options && (
            <p role="alert" className="text-sm font-semibold text-default-error">
              {errors.options}
            </p>
          )}
          <p className="text-sm text-default-secondary">Harga tambahan boleh Rp0. Minimal dua pilihan.</p>
        </fieldset>
        <ActionRow>
          <Button width="auto" type="outline" color="light" onClick={onClose} disabled={busy}>
            Batal
          </Button>
          <Button width="auto" htmlType="submit" isLoading={busy}>
            Simpan slot
          </Button>
        </ActionRow>
      </form>
    </Dialog>
  )
}
