import { Alert, Skeleton, Switch } from '@umkmall/ui/primitives'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { Page, Panel } from '@/components/page'
import { notifySuccess, showError } from '@/lib/feedback'
import { loadQuota, setAssistantWrite, type QuotaResult } from '../asisten/-api'

// Asisten POS (design 73, rule "Draf hanya tersimpan setelah ketukan Simpan"): the owner's "Mencatat" switch. Off, the
// assistant only reads. On, every staff member can have it prepare the records their own role allows; each one is
// saved only when that person taps Simpan, and is listed in Log aktivitas.
export const Route = createFileRoute('/pengaturan/asisten-pos')({
  loader: () => loadQuota().catch((): QuotaResult => ({ ok: false, status: 0, error: '' })),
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
  const first = Route.useLoaderData()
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
