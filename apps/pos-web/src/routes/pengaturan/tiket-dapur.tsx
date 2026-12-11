import { Alert, Button, CheckBox, Dialog, Icon, Skeleton, Switch, TextField } from '@lapak/ui/primitives'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { useConfirm } from '@/components/confirm'
import { Empty, Page, Panel } from '@/components/page'
import { useCan, useIsOwner } from '@/components/shell'
import { notifySuccess, showError } from '@/lib/feedback'
import {
  categoriesText,
  categoryChoices,
  MAX_STATION_NAME,
  MAX_STATIONS,
  stationErrors,
  unroutedText,
} from './-kitchen'
import { switchToast, type RestaurantSettings } from './-restaurant'
import {
  deleteStation,
  loadRestaurant,
  loadStations,
  saveRestaurant,
  saveStation,
  type KitchenStation,
  type KitchenStations,
} from './-restaurant-api'

// UMK-2385 design 77 screen 3: Pengaturan > Tiket dapur. Stations ("Dapur", "Bar") and the menu categories each one
// makes; after payment the till prints one ticket per station, without prices. The switch is the owner's (Mode
// restoran's "Tiket dapur"); stations change with catalog.manage. Printers per station come with the Android app.
export const Route = createFileRoute('/pengaturan/tiket-dapur')({
  loader: async () => {
    const [settings, stations] = await Promise.all([loadRestaurant(), loadStations()])
    return { settings, stations }
  },
  pendingComponent: Loading,
  component: KitchenScreen,
})

const crumbs = [{ label: 'Pengaturan', to: '/pengaturan' }, { label: 'Tiket dapur' }]
const FAILED = { action: 'menyimpan station', title: 'Station belum bisa disimpan' }

function Loading() {
  return (
    <Page title="Tiket dapur" crumbs={crumbs}>
      <Panel className="flex flex-col gap-4 p-4 md:p-6">
        <div role="status" aria-label="Memuat" className="flex max-w-2xl flex-col gap-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      </Panel>
    </Page>
  )
}

function KitchenScreen() {
  const first = Route.useLoaderData()
  const isOwner = useIsOwner()
  const canEdit = useCan('catalog.manage')
  const [settings, setSettings] = useState<RestaurantSettings | null>(first.settings.ok ? first.settings.data : null)
  const [all, setAll] = useState<KitchenStations | null>(first.stations.ok ? first.stations.data : null)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<{ station?: KitchenStation } | null>(null)
  const confirm = useConfirm()

  if (!settings || !all) {
    const error = (!first.settings.ok && first.settings.error) || (!first.stations.ok && first.stations.error)
    return (
      <Page title="Tiket dapur" crumbs={crumbs}>
        <Alert variant="danger">{error || 'Tiket dapur belum bisa dimuat. Muat ulang halaman ini.'}</Alert>
      </Page>
    )
  }

  const toggle = async (on: boolean) => {
    setBusy(true)
    const r = await saveRestaurant({ data: { kitchenTickets: on } }).catch(() => ({ ok: false as const, error: '', status: 0 }))
    setBusy(false)
    if (!r.ok)
      return showError(
        { status: r.status ?? 0, error: r.error || 'Saklar kembali ke keadaan semula.' },
        { action: 'mengubah tiket dapur', title: 'Pilihan belum bisa disimpan', fallback: 'Saklar kembali ke keadaan semula.' },
      )
    setSettings(r.data)
    notifySuccess(switchToast('Tiket dapur', on))
  }

  const remove = (st: KitchenStation) =>
    confirm.ask(
      `Hapus station ${st.name}?`,
      async () => {
        const r = await deleteStation({ data: st.id })
        if (!r.ok) return { status: r.status, error: r.error || 'Station belum bisa dihapus.' }
        setAll(r.data)
        notifySuccess('Station dihapus')
      },
      {
        body: 'Kategorinya tidak lagi tercetak di tiket sampai Anda memasukkannya ke station lain. Penjualan lama tidak berubah.',
        action: 'menghapus station',
      },
    )

  const unrouted = all.stations.length ? unroutedText(all.unroutedCategories) : null
  return (
    <Page title="Tiket dapur" crumbs={crumbs}>
      <Panel className="flex flex-col gap-5 p-4 md:p-6">
        {!settings.enabled ? (
          <Alert variant="info">
            Mode restoran sedang mati, jadi tiket dapur tidak dicetak.{' '}
            <Link to="/pengaturan/mode-restoran" className="font-semibold underline">
              Buka Mode restoran
            </Link>
          </Alert>
        ) : (
          <div className="max-w-2xl">
            <Switch
              label={
                <span className="flex flex-col">
                  <span className="font-semibold text-default-primary">Cetak tiket dapur</span>
                  <span className="text-sm text-default-secondary">Otomatis setelah bayar, satu tiket per station</span>
                </span>
              }
              checked={settings.kitchenTickets}
              loading={busy}
              disabled={!isOwner || busy}
              onCheckedChange={(v) => void toggle(v)}
            />
            {!isOwner && <p className="mt-1 text-sm text-default-secondary">Hanya pemilik yang bisa menyalakan atau mematikan.</p>}
          </div>
        )}

        <section aria-labelledby="station" className="flex max-w-2xl flex-col gap-3">
          <h2 id="station" className="text-lg font-semibold text-default-primary">
            Station
          </h2>
          {all.stations.length === 0 ? (
            <Empty
              kind="receipt"
              title="Belum ada station"
              action={
                canEdit ? (
                  <Button width="auto" onClick={() => setEditing({})}>
                    Tambah station
                  </Button>
                ) : undefined
              }
            >
              Buat station seperti Dapur atau Bar, lalu pilih kategori menu yang dibuat di sana.
            </Empty>
          ) : (
            <ul className="divide-y divide-default-primary rounded-xl border border-default-primary">
              {all.stations.map((st) => (
                <li key={st.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-semibold">{st.name}</p>
                    <p className="text-sm text-default-secondary">{categoriesText(st)}</p>
                  </div>
                  {canEdit && (
                    <ActionRow>
                      <Button type="outline" color="light" width="auto" onClick={() => remove(st)}>
                        Hapus
                      </Button>
                      <Button type="outline" color="primary" width="auto" onClick={() => setEditing({ station: st })}>
                        Ubah
                      </Button>
                    </ActionRow>
                  )}
                </li>
              ))}
            </ul>
          )}
          {unrouted && <Alert variant="warning">{unrouted}</Alert>}
          {canEdit && all.stations.length > 0 && all.stations.length < MAX_STATIONS && (
            <Button type="text" color="primary" width="auto" onClick={() => setEditing({})}>
              <Icon name="plus" size="sm" aria-hidden />
              Tambah station
            </Button>
          )}
          {all.stations.length >= MAX_STATIONS && (
            <p className="text-sm text-default-secondary">Satu toko paling banyak {MAX_STATIONS} station.</p>
          )}
          <p className="text-sm text-default-secondary">
            Satu penjualan bisa menghasilkan beberapa tiket, satu per station. Tiket tidak memuat harga.
          </p>
        </section>
      </Panel>
      <StationEditor
        open={editing !== null}
        station={editing?.station}
        all={all}
        onClose={() => setEditing(null)}
        onSaved={(next, isNew) => {
          setAll(next)
          setEditing(null)
          notifySuccess(isNew ? 'Station ditambahkan' : 'Station disimpan')
        }}
      />
      {confirm.dialog}
    </Page>
  )
}

function StationEditor({
  open,
  station,
  all,
  onClose,
  onSaved,
}: {
  open: boolean
  station?: KitchenStation
  all: KitchenStations
  onClose: () => void
  onSaved: (next: KitchenStations, isNew: boolean) => void
}) {
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState<string | null>(null)
  // A fresh form each time the dialog opens, for this station or a new one.
  const key = open ? (station?.id ?? 'new') : null
  if (key !== shown) {
    setShown(key)
    setName(station?.name ?? '')
    setPicked(station?.categories.map((c) => c.id) ?? [])
    setErrors({})
  }
  const choices = categoryChoices(all, station?.id ?? null)

  const save = async () => {
    const found = stationErrors(
      name,
      all.stations.filter((s) => s.id !== station?.id).map((s) => s.name),
    )
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true)
    const r = await saveStation({ data: { id: station?.id, input: { name: name.trim(), categoryIds: picked } } }).catch(
      () => ({ ok: false as const, error: '', status: 0 }),
    )
    setBusy(false)
    if (!r.ok) {
      if ('errors' in r && r.errors) setErrors(r.errors)
      return showError(r, FAILED)
    }
    onSaved(r.data, !station)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && !busy && onClose()}
      centered
      size="medium"
      title={station ? `Ubah ${station.name}` : 'Station baru'}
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
          label="Nama station"
          placeholder="Contoh: Dapur"
          maxLength={MAX_STATION_NAME}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={errors.name}
          required
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="pb-1 text-sm font-medium text-default-primary">Kategori yang dibuat di sini</legend>
          {choices.length === 0 ? (
            <p className="text-sm text-default-secondary">Belum ada kategori. Buat kategori di halaman Produk dulu.</p>
          ) : (
            choices.map((c) => (
              <CheckBox
                key={c.id}
                label={c.takenBy ? `${c.name} (di ${c.takenBy})` : c.name}
                checked={picked.includes(c.id)}
                disabled={c.takenBy !== null}
                onChange={(e) => setPicked((p) => (e.target.checked ? [...p, c.id] : p.filter((x) => x !== c.id)))}
              />
            ))
          )}
          {errors.categoryIds && (
            <p role="alert" className="text-sm font-semibold text-default-error">
              {errors.categoryIds}
            </p>
          )}
          <p className="text-sm text-default-secondary">Satu kategori hanya masuk satu station.</p>
        </fieldset>
        <ActionRow>
          <Button width="auto" type="outline" color="light" onClick={onClose} disabled={busy}>
            Batal
          </Button>
          <Button width="auto" htmlType="submit" isLoading={busy}>
            Simpan station
          </Button>
        </ActionRow>
      </form>
    </Dialog>
  )
}
