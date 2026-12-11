import { Alert, Badge, Skeleton, Switch } from '@lapak/ui/primitives'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { Page, Panel } from '@/components/page'
import { notifySuccess, showError } from '@/lib/feedback'
import { loadQuota, setAssistantWrite, type QuotaResult } from '../asisten/-api'
import { loadPersonas, setPersona, type PersonasResult } from '../asisten/-personas-api'
import { accessText, STATE_TEXT, type Persona } from '../asisten/-personas'

// Asisten POS (design 73, rule "Draf hanya tersimpan setelah ketukan Simpan"): the owner's "Mencatat" switch. Off, the
// assistant only reads. On, every staff member can have it prepare the records their own role allows; each one is
// saved only when that person taps Simpan, and is listed in Log aktivitas.
export const Route = createFileRoute('/pengaturan/asisten-pos')({
  loader: async () => {
    const [quota, personas] = await Promise.all([
      loadQuota().catch((): QuotaResult => ({ ok: false, status: 0, error: '' })),
      loadPersonas().catch((): PersonasResult => ({ ok: false, status: 0 })),
    ])
    return { quota, personas }
  },
  pendingComponent: SettingsLoading,
  component: SettingsScreen,
})

const crumbs = [{ label: 'Pengaturan', to: '/pengaturan' }, { label: 'Asisten POS' }]

const CAN = [
  'Mencatat pengeluaran yang dibayar di luar laci',
  'Menambah produk baru',
  'Membuat voucher baru, diskon paling besar 30%',
  'Menambah pelanggan baru (nama saja)',
]
const NEVER = [
  'Membatalkan struk atau mengembalikan uang',
  'Mengubah harga atau produk yang sudah ada',
  'Mengambil uang laci',
  'Mengubah staf atau izin',
]

function SettingsLoading() {
  return (
    <Page title="Asisten POS" crumbs={crumbs}>
      <Panel className="flex flex-col gap-4 p-4 md:p-6">
        <div role="status" aria-label="Memuat" className="flex flex-col gap-4">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-14 w-full max-w-xl" />
        </div>
      </Panel>
    </Page>
  )
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm text-default-secondary">
      {items.map((i) => (
        <li key={i}>{i}</li>
      ))}
    </ul>
  )
}

function SettingsScreen() {
  const { quota: first, personas } = Route.useLoaderData()
  const router = useRouter()
  const [on, setOn] = useState(first.ok ? first.quota.writeEnabled : false)
  const [busy, setBusy] = useState(false)

  if (!first.ok) {
    return (
      <Page title="Asisten POS" crumbs={crumbs}>
        <Alert variant="danger">{first.error || 'Pengaturan asisten belum bisa dimuat. Coba lagi.'}</Alert>
      </Page>
    )
  }

  const change = async (next: boolean) => {
    setBusy(true)
    const r = await setAssistantWrite({ data: { on: next } }).catch(() => ({ ok: false, status: 0 }))
    setBusy(false)
    if (!r.ok) {
      showError(
        { status: r.status, error: 'Saklar tetap seperti semula.' },
        { action: 'mengubah izin asisten', title: 'Izin asisten belum berubah', fallback: 'Saklar tetap seperti semula.' },
      )
      return
    }
    setOn(next)
    notifySuccess(next ? 'Asisten POS boleh mencatat' : 'Asisten POS hanya membaca')
    void router.invalidate()
  }

  return (
    <Page title="Asisten POS" crumbs={crumbs}>
      <Panel className="flex flex-col gap-5 p-4 md:p-6">
        <div className="flex flex-col gap-1" data-guide="asisten-pos-status">
          <h2 className="text-lg font-semibold text-default-primary">Izin asisten</h2>
          <p className="text-sm text-default-secondary">
            {on
              ? 'Asisten boleh menyiapkan catatan. Tidak ada yang tersimpan sampai orang yang bertanya menekan Simpan.'
              : 'Asisten hanya membaca data toko.'}
          </p>
        </div>
        <div className="flex max-w-xl flex-col gap-1" data-guide="asisten-pos-switch">
          <Switch label="Mencatat" checked={on} loading={busy} disabled={busy} onCheckedChange={(v) => void change(v)} />
          <div className="pl-14">
            <p className="pb-1 text-sm text-default-secondary">Sesuai izin peran tiap staf, asisten bisa:</p>
            <Bullets items={CAN} />
          </div>
        </div>
        <div className="flex max-w-xl flex-col gap-1 rounded-[12px] bg-default-secondary p-4" data-guide="asisten-pos-never">
          <p className="text-sm font-medium text-default-primary">Selalu dilarang</p>
          <Bullets items={NEVER} />
        </div>
        {personas.ok && personas.personas.length > 0 && <PersonaSwitches initial={personas.personas} />}
        <p className="text-sm text-default-secondary">
          Layanan luar yang boleh dipakai asisten diatur di{' '}
          <Link to="/pengaturan/koneksi" className="font-semibold text-default-brand underline-offset-2 hover:underline">
            Koneksi asisten
          </Link>
          .
        </p>
        <p className="text-sm text-default-secondary">
          Setiap catatan yang disimpan lewat asisten ada di{' '}
          <Link to="/pengaturan/log-aktivitas" className="font-semibold text-default-brand underline-offset-2 hover:underline">
            Log aktivitas
          </Link>
          .
        </p>
      </Panel>
    </Page>
  )
}

/**
 * Design 82 v8: the four preset assistants. The owner turns each on or off (Asisten Kasir alone at first); each has
 * fixed tools; every answer and every connector action is charged by what it really used. A role that may not use one sees it locked in the chat.
 */
function PersonaSwitches({ initial }: { initial: Persona[] }) {
  const [list, setList] = useState(initial)
  const [busy, setBusy] = useState<string | null>(null)
  const change = async (p: Persona, on: boolean) => {
    setBusy(p.id)
    const r = await setPersona({ data: { id: p.id, enabled: on } }).catch(() => ({ ok: false, status: 0 }))
    setBusy(null)
    if (!r.ok) {
      showError(
        { status: r.status, error: 'Saklar tetap seperti semula.' },
        { action: `mengubah ${p.name}`, title: `${p.name} belum berubah`, fallback: 'Saklar tetap seperti semula.' },
      )
      return
    }
    setList((l) => l.map((x) => (x.id === p.id ? { ...x, state: on ? 'ready' : 'off' } : x)))
    notifySuccess(on ? `${p.name} dinyalakan` : `${p.name} dimatikan`)
  }
  return (
    <div className="flex max-w-2xl flex-col gap-3" data-guide="asisten-pos-personas">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-default-primary">Asisten siap pakai</h2>
        <p className="text-sm text-default-secondary">
          Tiap asisten punya tugas dan alat tetap. Otomatis memilih asisten yang cocok bila lebih dari satu menyala.
          Kredit dipotong sesuai pemakaian: tiap jawaban, termasuk saat Otomatis memilih asisten, dan tiap tindakan di
          Gmail, Sheets, Kalender, atau media sosial.
        </p>
      </div>
      <ul className="flex flex-col divide-y divide-default-primary rounded-[12px] border border-default-primary">
        {list.map((p) => (
          <li key={p.id} className="flex flex-col gap-2 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-default-primary">{p.name}</strong>
              <Badge color={p.state === 'off' ? 'light' : 'success'}>{STATE_TEXT[p.state === 'off' ? 'off' : 'ready']}</Badge>
            </div>
            <p className="text-sm text-default-secondary">{p.job}</p>
            <p className="text-xs text-default-secondary">{accessText(p)}</p>
            <Switch
              label={p.state === 'off' ? `${p.name} mati` : `${p.name} menyala`}
              checked={p.state !== 'off'}
              loading={busy === p.id}
              disabled={busy !== null}
              onCheckedChange={(v) => void change(p, v)}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}
