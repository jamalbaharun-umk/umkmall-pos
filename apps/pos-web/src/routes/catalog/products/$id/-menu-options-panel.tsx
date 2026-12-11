import { Alert, Button, Dialog, Icon, SelectionCard, Skeleton, Switch, TextField } from '@lapak/ui/primitives'
import { useEffect, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { useConfirm } from '@/components/confirm'
import { Panel } from '@/components/page'
import { notifySuccess, showError } from '@/lib/feedback'
import { formatMoneyInput } from '@/lib/money-input'
import { loadRestaurant } from '../../../pengaturan/-restaurant-api'
import type { Product } from '../../-api'
import {
  attachable,
  emptyGroupForm,
  formOf,
  groupInput,
  groupRule,
  groupsOfProduct,
  MAX_GROUPS_PER_PRODUCT,
  MAX_OPTIONS_PER_GROUP,
  newOptionRow,
  optionCountText,
  otherUsers,
  rowErrors,
  type GroupForm,
  type OptionGroup,
  type OptionGroups,
} from '../-menu-groups'
import { loadOptionGroups, saveOptionGroup, setProductGroups } from '../-menu-groups-api'

const SAVED = 'Pilihan menu disimpan'
const FAILED = { action: 'menyimpan pilihan menu', title: 'Pilihan menu belum bisa disimpan' }

/**
 * UMK-2385 design 75, screens 1 and 2: the menu choices a product asks at the till ("Level manis", "Tambahan"). Shown
 * while Mode restoran and its Pilihan menu are on, or when the product already has groups (kept while it is off).
 */
export function MenuOptionsPanel({ product, canEdit }: { product: Product; canEdit: boolean }) {
  const [state, setState] = useState<{ all: OptionGroups; on: boolean } | 'loading' | 'error'>('loading')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<{ group?: OptionGroup } | null>(null)
  const confirm = useConfirm()

  const load = async () => {
    const [g, r] = await Promise.all([loadOptionGroups(), loadRestaurant()])
    if (!g.ok) return setState('error')
    setState({ all: g.data, on: r.ok && r.data.enabled && r.data.menuOptions })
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
        <p>Pilihan menu belum bisa dimuat.</p>
        <Button type="outline" color="primary" width="auto" onClick={() => void load()}>
          Coba lagi
        </Button>
      </Panel>
    )

  const mine = groupsOfProduct(state.all, product.id)
  if (!state.on && mine.length === 0) return null
  const ids = mine.map((g) => g.id)

  const attach = async (groupIds: string[]) => {
    const r = await setProductGroups({ data: { productId: product.id, groupIds } })
    if (!r.ok) return r
    notifySuccess(SAVED)
    await load()
  }
  const detach = (g: OptionGroup) =>
    confirm.ask(
      `Lepas ${g.name} dari ${product.name}?`,
      () => attach(ids.filter((id) => id !== g.id)),
      {
        label: 'Lepas',
        action: 'melepas grup pilihan',
        body: 'Kasir tidak menanyakannya lagi untuk menu ini. Grupnya tetap tersimpan dan penjualan lama tidak berubah.',
      },
    )

  return (
    <Panel className="p-4 sm:p-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Pilihan menu</h2>
        <p className="text-sm text-default-secondary">
          Kasir menanyakan pilihan ini saat menu diketuk, contoh level manis atau tambahan.
        </p>
      </div>
      {!state.on && (
        <Alert variant="info" className="mt-3">
          Pilihan menu sedang mati di Mode restoran. Kasir tidak menanyakannya sampai dinyalakan lagi.
        </Alert>
      )}
      {mine.length === 0 ? (
        <p className="mt-4 text-sm text-default-secondary">Belum ada grup pilihan. Menu ini langsung masuk keranjang.</p>
      ) : (
        <ul className="mt-4 divide-y divide-default-primary rounded-xl border border-default-primary">
          {mine.map((g) => (
            <li key={g.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="font-semibold">{g.name}</p>
                <p className="text-sm text-default-secondary">
                  {groupRule(g)} · {optionCountText(g)}
                </p>
              </div>
              {canEdit && (
                <ActionRow>
                  <Button type="outline" color="light" width="auto" onClick={() => detach(g)}>
                    Lepas
                  </Button>
                  <Button type="outline" color="primary" width="auto" onClick={() => setEditing({ group: g })}>
                    Ubah
                  </Button>
                </ActionRow>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && mine.length < MAX_GROUPS_PER_PRODUCT && (
        <Button
          className="mt-3"
          type="text"
          color="primary"
          width="auto"
          onClick={() => (attachable(state.all, product.id).length ? setAdding(true) : setEditing({}))}
        >
          <Icon name="plus" size="sm" aria-hidden />
          Tambah grup pilihan
        </Button>
      )}
      {canEdit && mine.length >= MAX_GROUPS_PER_PRODUCT && (
        <p className="mt-3 text-sm text-default-secondary">Satu menu paling banyak {MAX_GROUPS_PER_PRODUCT} grup pilihan.</p>
      )}

      <AddGroupDialog
        open={adding}
        groups={attachable(state.all, product.id)}
        onClose={() => setAdding(false)}
        onNew={() => {
          setAdding(false)
          setEditing({})
        }}
        onAttach={async (id) => {
          const r = await attach([...ids, id])
          if (r) showError(r, FAILED)
          else setAdding(false)
        }}
      />
      <GroupEditor
        open={editing !== null}
        group={editing?.group}
        sharedWith={editing?.group ? otherUsers(state.all, editing.group.id, product.id) : 0}
        onClose={() => setEditing(null)}
        onSaved={async (saved, isNew) => {
          if (isNew) {
            const r = await setProductGroups({ data: { productId: product.id, groupIds: [...ids, saved.id] } })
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

/** Attach a group the store already has (one "Level pedas" for every noodle), or start a new one. */
function AddGroupDialog({
  open,
  groups,
  onClose,
  onNew,
  onAttach,
}: {
  open: boolean
  groups: OptionGroup[]
  onClose: () => void
  onNew: () => void
  onAttach: (id: string) => Promise<void>
}) {
  const [pick, setPick] = useState<string>('new')
  const [busy, setBusy] = useState(false)
  useEffect(() => setPick('new'), [open])
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()} centered size="small" title="Tambah grup pilihan">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pb-6">
        <SelectionCard
          label="Pakai grup yang sudah ada atau buat baru"
          options={[
            ...groups.map((g) => ({ value: g.id, label: g.name, badge: groupRule(g) })),
            { value: 'new', label: 'Buat grup baru' },
          ]}
          value={[pick]}
          onValueChange={(v) => setPick(v.slice(-1)[0] ?? 'new')}
        />
        <ActionRow>
          <Button width="auto" type="outline" color="light" onClick={onClose} disabled={busy}>
            Batal
          </Button>
          <Button
            width="auto"
            isLoading={busy}
            onClick={async () => {
              if (pick === 'new') return onNew()
              setBusy(true)
              await onAttach(pick)
              setBusy(false)
            }}
          >
            {pick === 'new' ? 'Lanjut' : 'Pasang grup'}
          </Button>
        </ActionRow>
      </div>
    </Dialog>
  )
}

/** Screen 2: one group. Saving replaces its list of choices; a choice left out is removed. */
function GroupEditor({
  open,
  group,
  sharedWith,
  onClose,
  onSaved,
}: {
  open: boolean
  group?: OptionGroup
  sharedWith: number
  onClose: () => void
  onSaved: (group: OptionGroup, isNew: boolean) => Promise<void>
}) {
  const [form, setForm] = useState<GroupForm>(emptyGroupForm)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setForm(group ? formOf(group) : emptyGroupForm())
    setErrors({})
  }, [open, group])

  const set = <K extends keyof GroupForm>(k: K, v: GroupForm[K]) => setForm((f) => ({ ...f, [k]: v }))
  const setRow = (key: string, patch: Partial<GroupForm['options'][number]>) =>
    set('options', form.options.map((o) => (o.key === key ? { ...o, ...patch } : o)))
  const rows = rowErrors(form, errors)

  const save = async () => {
    const r = groupInput(form)
    if (!r.ok) return setErrors(r.errors)
    setBusy(true)
    const res = await saveOptionGroup({ data: { id: group?.id, input: r.input } })
    if (!res.ok) {
      setBusy(false)
      const e = res.errors ?? {}
      // pos-api names the limit maxSelect (and the rule between both minSelect): the form has one field for it.
      setErrors({ ...e, ...(e.maxSelect || e.minSelect ? { max: e.maxSelect ?? e.minSelect } : {}) })
      showError(res, FAILED)
      return
    }
    await onSaved(res.data, !group)
    setBusy(false)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && !busy && onClose()}
      centered
      size="medium"
      title={group ? `Ubah ${group.name}` : 'Grup pilihan baru'}
    >
      <form
        noValidate
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pb-6"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        {sharedWith > 0 && (
          <Alert variant="info">Grup ini juga dipakai {sharedWith} menu lain. Perubahan berlaku untuk semuanya.</Alert>
        )}
        <TextField
          label="Nama grup"
          placeholder="Contoh: Level manis"
          maxLength={60}
          value={form.name}
          error={errors.name}
          onChange={(e) => set('name', e.target.value)}
        />
        <Switch
          label={
            <span className="flex flex-col">
              <span className="font-semibold">Wajib dipilih</span>
              <span className="text-sm text-default-secondary">Kasir harus memilih dulu</span>
            </span>
          }
          checked={form.required}
          onCheckedChange={(v) => set('required', v)}
        />
        <TextField
          label="Boleh pilih paling banyak"
          inputMode="numeric"
          maxLength={2}
          value={form.max}
          error={errors.max}
          onChange={(e) => set('max', e.target.value.replace(/\D/g, ''))}
        />
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-semibold">Pilihan</legend>
          {form.options.map((o, i) => (
            <div key={o.key} className="flex flex-col gap-2 rounded-xl border border-default-primary p-3">
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
                <TextField
                  label={`Pilihan ${i + 1}`}
                  placeholder="Contoh: Extra shot"
                  maxLength={60}
                  value={o.name}
                  error={rows[o.key]?.name}
                  onChange={(e) => setRow(o.key, { name: e.target.value })}
                />
                <TextField
                  label="Harga tambahan"
                  placeholder="0"
                  inputMode="numeric"
                  value={o.price}
                  error={rows[o.key]?.price}
                  onChange={(e) => setRow(o.key, { price: formatMoneyInput(e.target.value, o.price) })}
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <Switch
                  label={o.soldOut ? 'Habis' : 'Tersedia'}
                  checked={!o.soldOut}
                  onCheckedChange={(v) => setRow(o.key, { soldOut: !v })}
                />
                <Button
                  type="text"
                  color="danger"
                  iconOnly
                  aria-label={`Hapus pilihan ${o.name || i + 1}`}
                  disabled={form.options.length === 1}
                  onClick={() => set('options', form.options.filter((x) => x.key !== o.key))}
                >
                  <Icon name="trash" className="size-4" aria-hidden />
                </Button>
              </div>
            </div>
          ))}
          {errors.options && (
            <p role="alert" className="text-sm font-semibold text-default-error">
              {errors.options}
            </p>
          )}
          {form.options.length < MAX_OPTIONS_PER_GROUP && (
            <Button type="text" color="primary" width="auto" onClick={() => set('options', [...form.options, newOptionRow()])}>
              <Icon name="plus" size="sm" aria-hidden />
              Tambah pilihan
            </Button>
          )}
          <p className="text-sm text-default-secondary">
            Harga tambahan boleh Rp0. Pilihan yang habis tidak bisa dipilih di kasir.
          </p>
        </fieldset>
        <ActionRow>
          <Button width="auto" type="outline" color="light" onClick={onClose} disabled={busy}>
            Batal
          </Button>
          <Button width="auto" htmlType="submit" isLoading={busy}>
            Simpan grup
          </Button>
        </ActionRow>
      </form>
    </Dialog>
  )
}
