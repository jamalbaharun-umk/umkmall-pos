import { Alert, Button, CheckBox, Select, Skeleton, Switch, TextField } from '@lapak/ui/primitives'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { NoAccess, Page, Panel } from '@/components/page'
import { useIsOwner } from '@/components/shell'
import { notifySuccess, showError } from '@/lib/feedback'
import { loadAutoSettings, saveAutoSettings } from '../asisten/-auto-api'
import { ALERT_CHOICES, estimateText, HOURS, hourText, type AlertKind, type Settings } from '../asisten/-auto'

// Design 81 screens 6, 7 and desktop 14: the owner turns Asisten otomatis and each kind on, picks the hour and the
// alert kinds, and caps the month's automatic credits. Everything starts off.
export const Route = createFileRoute('/pengaturan/asisten-otomatis')({
  loader: () => loadAutoSettings(),
  pendingComponent: SettingsLoading,
  component: SettingsScreen,
})

const crumbs = [{ label: 'Pengaturan', to: '/pengaturan' }, { label: 'Asisten otomatis' }]
const HOUR_OPTIONS = HOURS.map((h) => ({ value: String(h), label: hourText(h) }))

function SettingsLoading() {
  return (
    <Page title="Asisten otomatis" crumbs={crumbs}>
      <Panel className="flex flex-col gap-4 p-4 md:p-6">
        <div role="status" aria-label="Memuat" className="flex flex-col gap-4">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-14 w-full max-w-xl" />
          <Skeleton className="h-14 w-full max-w-xl" />
        </div>
      </Panel>
    </Page>
  )
}

function Row({ help, children }: { help: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-14 flex-col justify-center gap-1 py-2">
      {children}
      <span className="pl-14 text-sm text-default-secondary">{help}</span>
    </div>
  )
}

function SettingsScreen() {
  const first = Route.useLoaderData()
  const owner = useIsOwner()
  if (!owner) return <NoAccess permission="payments.manage" />
  if (!first.ok)
    return (
      <Page title="Asisten otomatis" crumbs={crumbs}>
        <Alert variant="danger">{first.error || 'Pengaturan belum bisa dimuat. Coba lagi.'}</Alert>
      </Page>
    )
  return <Form initial={first.data} />
}

function Form({ initial }: { initial: Settings }) {
  const router = useRouter()
  const [s, setS] = useState(initial)
  const [cap, setCap] = useState(String(initial.monthlyCap))
  const [capError, setCapError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((x) => ({ ...x, [k]: v }))
  const capNumber = /^\d{1,4}$/.test(cap.trim()) ? Number(cap.trim()) : NaN
  const toggleKind = (k: AlertKind, on: boolean) =>
    set('alertKinds', on ? [...new Set([...s.alertKinds, k])] : s.alertKinds.filter((x) => x !== k))

  const save = async () => {
    if (!Number.isInteger(capNumber) || capNumber > 1000) {
      setCapError('Isi angka 0 sampai 1000.')
      return
    }
    setCapError(null)
    setBusy(true)
    const r = await saveAutoSettings({
      data: {
        enabled: s.enabled,
        summary: s.summary,
        alerts: s.alerts,
        promo: s.promo,
        hour: s.hour,
        alertKinds: s.alertKinds,
        monthlyCap: capNumber,
      },
    }).catch(() => null)
    setBusy(false)
    if (!r?.ok) {
      showError(r && !r.ok ? { status: r.status, error: r.error } : null, {
        action: 'menyimpan pengaturan asisten otomatis',
        title: 'Pengaturan belum tersimpan',
        fallback: 'Isian tetap ada. Coba simpan lagi.',
      })
      return
    }
    setS(r.data)
    setCap(String(r.data.monthlyCap))
    notifySuccess('Pengaturan otomatis disimpan')
    void router.invalidate()
  }

  const off = !s.enabled
  return (
    <Page title="Asisten otomatis" crumbs={crumbs}>
      {!s.aiEnabled && <Alert variant="info">Asisten belum aktif di POS ini. Pengaturan tetap bisa disimpan untuk nanti.</Alert>}
      <Panel className="flex flex-col gap-4 p-4 md:p-6">
        <div className="flex max-w-xl flex-col divide-y divide-default-primary">
          <Row help="Kerjakan sendiri tanpa ditanya">
            <Switch label="Asisten otomatis" checked={s.enabled} onCheckedChange={(v) => set('enabled', v)} />
          </Row>
          <Row help={`Setiap hari ${hourText(s.hour)}, 1 kredit`}>
            <Switch label="Ringkasan pagi" checked={s.summary} disabled={off} onCheckedChange={(v) => set('summary', v)} />
          </Row>
          <Row help="Bila ada, 1 kredit per hari">
            <Switch label="Peringatan usaha" checked={s.alerts} disabled={off} onCheckedChange={(v) => set('alerts', v)} />
          </Row>
          <Row help="Setiap Senin, 2 kredit. Draf yang tidak disimpan tetap memakai 2 kredit.">
            <Switch label="Ide promo" checked={s.promo} disabled={off} onCheckedChange={(v) => set('promo', v)} />
          </Row>
        </div>

        <div className="grid max-w-xl gap-4 sm:grid-cols-2">
          <Select
            label="Jam ringkasan dan peringatan"
            options={HOUR_OPTIONS}
            value={String(s.hour)}
            onValueChange={(v) => set('hour', Number(v))}
          />
          <TextField
            label="Batas kredit otomatis per bulan"
            inputMode="numeric"
            value={cap}
            onChange={(e) => setCap(e.target.value)}
            error={capError ?? undefined}
          />
        </div>

        <fieldset className="flex max-w-xl flex-col gap-1" disabled={off || !s.alerts}>
          <legend className="pb-1 font-semibold text-default-primary">Peringatan apa saja</legend>
          {ALERT_CHOICES.map((c) => (
            <div key={c.kind} className="flex min-h-12 items-center">
              <CheckBox
                label={c.label}
                checked={s.alertKinds.includes(c.kind)}
                onChange={(e) => toggleKind(c.kind, e.target.checked)}
              />
            </div>
          ))}
        </fieldset>

        <p className="max-w-xl text-sm text-default-secondary">
          {estimateText({ ...s, monthlyCap: Number.isInteger(capNumber) ? capNumber : s.monthlyCap })} 20 kredit selalu
          disisakan untuk tanya jawab. Asisten hanya menerima jumlah, nama produk dan hitungan, tidak pernah nama, nomor
          atau catatan pelanggan.
        </p>
        <p className="max-w-xl text-sm text-default-secondary">
          Kuota habis?{' '}
          <Link to="/asisten/kuota" className="font-semibold text-default-brand underline-offset-2 hover:underline">
            Beli kuota
          </Link>
          . Ide promo disimpan sebagai draf voucher dan perlu saklar Mencatat di{' '}
          <Link to="/pengaturan/asisten-pos" className="font-semibold text-default-brand underline-offset-2 hover:underline">
            Asisten POS
          </Link>{' '}
          untuk disimpan.
        </p>
        <ActionRow>
          <Button width="auto" isLoading={busy} disabled={busy} onClick={() => void save()}>
            Simpan
          </Button>
        </ActionRow>
      </Panel>
    </Page>
  )
}
