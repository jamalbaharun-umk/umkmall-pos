import { Button, Icon, SelectionCard } from '@lapak/ui/primitives'
import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { LayoutTemplate, Calculator } from 'lucide-react'
import { useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { NoAccess, Page, Panel } from '@/components/page'
import { notifySuccess, showError } from '@/lib/feedback'
import { requireSession } from '@/lib/session-gate'
import { useCan, useIsOwner } from '@/components/shell'
import { BUSINESS_KINDS, MODE_FEATURE_NAMES } from '../pengaturan/-restaurant'
import { loadBusinessType, saveBusinessType, saveRestaurant } from '../pengaturan/-restaurant-api'

export const Route = createFileRoute('/mulai/')({
  loader: async () => {
    await requireSession()
    return { businessType: await loadBusinessType().catch(() => null) }
  },
  component: MulaiScreen,
})

type Step = 'type' | 'restaurant' | 'start'

/**
 * UMK-2385 design 74: Mulai first asks what the business is (six answers), while the store has no business type
 * saved. A food business sees which Restaurant mode features would turn on; "Lanjut" turns the mode on (owner only),
 * "Nanti saja" leaves it off. Then the three ways to start (design 44).
 */
function MulaiScreen() {
  const { businessType } = Route.useLoaderData()
  const [step, setStep] = useState<Step>(businessType === '' ? 'type' : 'start')
  if (step === 'type') return <BusinessStep onDone={(food) => setStep(food ? 'restaurant' : 'start')} />
  if (step === 'restaurant') return <RestaurantStep onDone={() => setStep('start')} />
  return <StartScreen />
}

const mulaiCrumbs = [{ label: 'Dasbor', to: '/' }, { label: 'Mulai' }]

function BusinessStep({ onDone }: { onDone: (food: boolean) => void }) {
  const canEdit = useCan('catalog.manage')
  const isOwner = useIsOwner()
  const [kind, setKind] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const next = async () => {
    if (!kind) return
    setBusy(true)
    const r = await saveBusinessType({ data: kind }).catch(() => ({ ok: false as const, error: '', status: 0 }))
    setBusy(false)
    if (!r.ok) {
      showError(
        { status: r.status ?? 0, error: r.error || 'Pilihan Anda belum tersimpan.' },
        { action: 'menyimpan jenis usaha', title: 'Jenis usaha belum bisa disimpan', fallback: 'Cek sinyal, lalu coba lagi.' },
      )
      return
    }
    notifySuccess('Jenis usaha disimpan')
    // Only the owner turns Restaurant mode on, so an admin goes straight to the ways to start.
    onDone(r.data.restaurantSuggested && isOwner)
  }

  return (
    <Page title="Usaha Anda apa?" crumbs={mulaiCrumbs}>
      {!canEdit ? (
        <NoAccess permission="Mengelola produk, kategori dan profil toko" />
      ) : (
        <Panel className="flex flex-col gap-4 p-4 md:p-6">
          <p className="text-default-secondary">Pilih yang paling dekat. Bisa diubah nanti di Pengaturan.</p>
          <SelectionCard
            aria-label="Jenis usaha"
            options={BUSINESS_KINDS.map((k) => ({ value: k.value, label: k.label }))}
            value={kind ? [kind] : []}
            onValueChange={(v) => setKind(v[0] ?? null)}
          />
          <ActionRow>
            <Button type="primary" color="primary" isLoading={busy} disabled={!kind || busy} onClick={() => void next()}>
              Lanjut
            </Button>
          </ActionRow>
        </Panel>
      )}
    </Page>
  )
}

function RestaurantStep({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false)

  const turnOn = async () => {
    setBusy(true)
    const r = await saveRestaurant({ data: { enabled: true } }).catch(() => ({ ok: false as const, error: '', status: 0 }))
    setBusy(false)
    if (!r.ok) {
      showError(
        { status: r.status ?? 0, error: r.error || 'Mode restoran masih mati.' },
        { action: 'menyalakan Mode restoran', title: 'Mode restoran belum bisa dinyalakan', fallback: 'Cek sinyal, lalu coba lagi.' },
      )
      return
    }
    notifySuccess('Mode restoran menyala')
    onDone()
  }

  return (
    <Page title="Mode restoran kami nyalakan" crumbs={mulaiCrumbs}>
      <Panel className="flex flex-col gap-4 p-4 md:p-6">
        <p className="text-default-secondary">Cocok untuk usaha makan dan minum. Fitur yang menyala:</p>
        <ul className="list-disc space-y-1 pl-5 text-default-primary">
          {MODE_FEATURE_NAMES.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
        <p className="text-sm text-default-secondary">
          Tiap fitur bisa dimatikan di Pengaturan. Bila Anda menekan Nanti saja, Mode restoran tetap mati.
        </p>
        <ActionRow>
          <Button type="outline" color="light" disabled={busy} onClick={onDone}>
            Nanti saja
          </Button>
          <Button type="primary" color="primary" isLoading={busy} disabled={busy} onClick={() => void turnOn()}>
            Lanjut
          </Button>
        </ActionRow>
      </Panel>
    </Page>
  )
}

/** Engineer A's recipe screen (UMK-2126) when it is built; until then "Mulai dari resep" opens a new product. */
const RECIPE_ROUTE = '/resep'

/**
 * UMK-2128 "Usaha Anda apa?" (design 44, screen 1): the first screen of a store without products. Three ways to
 * start, one tap each: a business template, a recipe (cost from ingredients), or moving data from another app (CSV).
 */
function StartScreen() {
  const canEdit = useCan('catalog.manage')
  const navigate = useNavigate()
  const router = useRouter()
  const hasRecipes = Boolean((router.routesByPath as unknown as Record<string, unknown>)[RECIPE_ROUTE])

  function go(value: string) {
    if (value === 'template') void navigate({ to: '/mulai/template' })
    else if (value === 'csv') void navigate({ to: '/catalog/products/impor' })
    else if (hasRecipes) void navigate({ to: RECIPE_ROUTE as '/' })
    else void navigate({ to: '/catalog/products/baru' })
  }

  return (
    <Page title="Mulai dari mana?" crumbs={mulaiCrumbs}>
      {!canEdit ? (
        <NoAccess permission="Mengelola produk, kategori dan profil toko" />
      ) : (
        <Panel className="flex flex-col gap-4 p-4 md:p-6">
          <p className="text-default-secondary">Pilih cara mulai. Semua bisa diubah nanti.</p>
          <SelectionCard
            aria-label="Pilih cara mulai"
            activation
            options={[
              {
                value: 'template',
                label: 'Mulai dari template',
                description: 'Kategori, satuan, dan contoh produk siap pakai.',
                icon: <LayoutTemplate className="size-6" aria-hidden />,
              },
              {
                value: 'hpp',
                label: 'Mulai dari resep',
                description: hasRecipes ? 'Hitung modal dari bahan, atau ambil resep dari UMKMall.' : 'Tambah produk dengan harga modal dan harga jual.',
                icon: <Calculator className="size-6" aria-hidden />,
              },
              {
                value: 'csv',
                label: 'Pindahkan data',
                description: 'Dari Excel, Moka, atau Majoo (CSV).',
                icon: <Icon name="file-excel" className="size-6" aria-hidden />,
              },
            ]}
            onValueChange={(v) => v[0] && go(v[0])}
          />
        </Panel>
      )}
    </Page>
  )
}
