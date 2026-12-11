import { Alert, Button, Chip, Skeleton, Switch } from '@lapak/ui/primitives'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { Page, Panel } from '@/components/page'
import { useIsOwner } from '@/components/shell'
import { notifySuccess, showError } from '@/lib/feedback'
import {
  FEATURES,
  lastOrderTypeOff,
  ORDER_TYPES,
  switchToast,
  type RestaurantSettings,
} from './-restaurant'
import { loadRestaurant, saveRestaurant } from './-restaurant-api'

// UMK-2385 design 74 (screens 4 and 5): Pengaturan > Mode restoran. The owner turns the mode and each feature on or
// off; an admin sees the same switches without changing them. Turning something off hides it from the till and
// keeps its data. Design 76's order types and starting type live here too.
export const Route = createFileRoute('/pengaturan/mode-restoran')({
  loader: () => loadRestaurant(),
  pendingComponent: Loading,
  component: RestaurantScreen,
})

const crumbs = [{ label: 'Pengaturan', to: '/pengaturan' }, { label: 'Mode restoran' }]

function Loading() {
  return (
    <Page title="Mode restoran" crumbs={crumbs}>
      <Panel className="flex flex-col gap-4 p-4 md:p-6">
        <div role="status" aria-label="Memuat" className="flex max-w-xl flex-col gap-4">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      </Panel>
    </Page>
  )
}

function Label({ title, hint }: { title: string; hint: string }) {
  return (
    <span className="flex flex-col">
      <span className="font-semibold text-default-primary">{title}</span>
      <span className="text-sm text-default-secondary">{hint}</span>
    </span>
  )
}

function RestaurantScreen() {
  const first = Route.useLoaderData()
  const router = useRouter()
  const isOwner = useIsOwner()
  const [s, setS] = useState<RestaurantSettings | null>(first.ok ? first.data : null)
  const [busy, setBusy] = useState<string | null>(null)

  if (!s) {
    return (
      <Page title="Mode restoran" crumbs={crumbs}>
        <Alert variant="danger">
          {(!first.ok && first.error) || 'Pengaturan Mode restoran belum bisa dimuat. Muat ulang halaman ini.'}
        </Alert>
      </Page>
    )
  }

  const change = async (key: string, patch: Partial<RestaurantSettings>, toast: string) => {
    setBusy(key)
    const r = await saveRestaurant({ data: patch }).catch(() => ({ ok: false as const, error: '', status: 0 }))
    setBusy(null)
    if (!r.ok) {
      showError(
        { status: r.status ?? 0, error: r.error || 'Saklar kembali ke keadaan semula.' },
        { action: 'mengubah Mode restoran', title: 'Pilihan belum bisa disimpan', fallback: 'Saklar kembali ke keadaan semula.' },
      )
      return
    }
    setS(r.data)
    notifySuccess(toast)
    void router.invalidate()
  }

  const locked = !isOwner || busy !== null
  const ownerNote = !isOwner && (
    <Alert variant="info">Hanya pemilik yang bisa mengubah Mode restoran. Anda bisa melihat pengaturannya.</Alert>
  )

  if (!s.enabled) {
    return (
      <Page title="Mode restoran" crumbs={crumbs}>
        <Panel className="flex flex-col gap-4 p-4 md:p-6">
          {ownerNote}
          <div className="flex max-w-xl flex-col gap-2">
            <Label title="Mode restoran" hint="Mati" />
            <p className="text-sm text-default-secondary">
              Nyalakan bila Anda menjual makanan atau minuman yang dibuat saat dipesan.
            </p>
          </div>
          {isOwner && (
            <div>
              <Button
                type="primary"
                color="primary"
                isLoading={busy === 'enabled'}
                disabled={locked}
                onClick={() => void change('enabled', { enabled: true }, switchToast('Mode restoran', true))}
              >
                Nyalakan
              </Button>
            </div>
          )}
        </Panel>
      </Page>
    )
  }

  const toggleType = (flag: 'dineIn' | 'takeaway' | 'ojol', label: string, on: boolean) => {
    if (!on && lastOrderTypeOff(s, flag)) {
      showError(
        { status: 422, error: 'Minimal satu jenis pesanan harus menyala.' },
        { action: 'mematikan jenis pesanan', title: 'Jenis pesanan belum bisa dimatikan', fallback: 'Nyalakan jenis lain dulu.' },
      )
      return
    }
    void change(flag, { [flag]: on }, switchToast(label, on))
  }

  return (
    <Page title="Mode restoran" crumbs={crumbs}>
      <Panel className="flex flex-col gap-5 p-4 md:p-6">
        {ownerNote}
        <div className="flex max-w-xl flex-col gap-4">
          <Switch
            label={<Label title="Mode restoran" hint="Untuk usaha makan dan minum" />}
            checked={s.enabled}
            loading={busy === 'enabled'}
            disabled={locked}
            onCheckedChange={(v) => void change('enabled', { enabled: v }, switchToast('Mode restoran', v))}
          />
          <hr className="border-default" />
          {FEATURES.map((f) => (
            <Switch
              key={f.key}
              label={<Label title={f.label} hint={f.hint} />}
              checked={s[f.key]}
              loading={busy === f.key}
              disabled={locked}
              onCheckedChange={(v) => void change(f.key, { [f.key]: v }, switchToast(f.label, v))}
            />
          ))}
          <p className="text-sm text-default-secondary">
            Bila dimatikan, data pilihan menu dan paket tetap tersimpan, hanya tidak tampil di kasir.
          </p>
        </div>

        {s.orderTypes && (
          <section className="flex max-w-xl flex-col gap-4" aria-labelledby="jenis-pesanan">
            <h2 id="jenis-pesanan" className="text-lg font-semibold text-default-primary">
              Jenis pesanan
            </h2>
            {ORDER_TYPES.map((t) => (
              <Switch
                key={t.key}
                label={<Label title={t.label} hint={t.hint} />}
                checked={s[t.flag]}
                loading={busy === t.flag}
                disabled={locked}
                onCheckedChange={(v) => toggleType(t.flag, t.label, v)}
              />
            ))}
            <fieldset className="flex flex-col gap-2">
              <legend className="pb-2 text-sm font-medium text-default-primary">Pilihan awal di kasir</legend>
              <div className="flex flex-wrap gap-2">
                {ORDER_TYPES.filter((t) => s[t.flag]).map((t) => (
                  <Chip
                    key={t.key}
                    state={s.defaultOrderType === t.key ? 'active' : 'default'}
                    aria-pressed={s.defaultOrderType === t.key}
                    disabled={locked}
                    onClick={() =>
                      s.defaultOrderType !== t.key &&
                      void change('defaultOrderType', { defaultOrderType: t.key }, `Pilihan awal: ${t.label}`)
                    }
                  >
                    {t.label}
                  </Chip>
                ))}
              </div>
            </fieldset>
          </section>
        )}
      </Panel>
    </Page>
  )
}
