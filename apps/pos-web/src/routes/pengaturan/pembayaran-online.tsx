import { Alert, Badge, Button, CheckBox, Icon, Select, Stepper, Switch, TextField } from '@umkmall/ui/primitives'
import { createFileRoute, isRedirect, useRouter } from '@tanstack/react-router'
import { listResource, saveResource, type PaymentMethod } from '../pelanggan/-api'
import { useEffect, useRef, useState } from 'react'
import { useConfirm } from '@/components/confirm'
import { Empty, Page, PageError, PageLoading, Panel, RequiredLabel, dateTime } from '@/components/page'
import { useCan } from '@/components/shell'
import { notifySuccess, showError } from '@/lib/feedback'
import { ActionRow } from '@/components/action-row'
import {
  BUSINESS_TYPES,
  PERMISSION,
  canEditDraft,
  canSwitchMethods,
  verifiesByInvite,
  describeOnlineError,
  draftErrors,
  draftOf,
  methodHint,
  helpLink,
  helpNumberText,
  rejectedHelpText,
  REJECTED_NEXT_STEPS,
  type HelpContact,
  methodLabel,
  isTestMethod,
  TEST_METHOD_WARNING,
  modeLabel,
  providerLabel,
  safeHostedUrl,
  setupSteps,
  statusView,
  stepWait,
  submitErrors,
  type DraftErrors,
  type DraftForm,
  type MerchantAccount,
} from '@/lib/online-payments'
import {
  loadOnlinePayments,
  saveOnlineDraft,
  setOnlineMethod,
  submitOnline,
  syncOnline,
  verificationLink,
  type OnlineFailure,
} from './-online-api'

export const Route = createFileRoute('/pengaturan/pembayaran-online')({
  loader: () => loadOnlinePayments(),
  pendingComponent: PageLoading,
  errorComponent: PageError,
  component: OnlinePaymentsPage,
})

const CRUMBS = [{ label: 'Pengaturan', to: '/pengaturan' }, { label: 'Pembayaran Online' }]
const POLL_MS = 30_000

/** "Pembayaran Online" (UMK-2020, owner only): register the store at a payment gateway, then switch QRIS and VA on. */
function OnlinePaymentsPage() {
  const { enabled, mode, accounts, helpUrl, help } = Route.useLoaderData()
  const canManage = useCan(PERMISSION)
  const router = useRouter()
  const waiting = accounts.some((a) => a.status === 'submitted')

  // Status arrives by webhook and the server's own checks: while one is waiting, look again now and then.
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(() => void router.invalidate(), POLL_MS)
    return () => clearInterval(t)
  }, [waiting, router])

  if (!canManage)
    return (
      <Page title="Pembayaran Online" crumbs={CRUMBS}>
        <Panel>
          {/* `data-forbidden`: no screen guide over the refusal (g67L-04). */}
          <div data-forbidden="">
            <Empty kind="lock" title="Hanya pemilik">
              Halaman ini memuat data usaha dan pencairan, jadi hanya pemilik toko yang bisa membukanya.
            </Empty>
          </div>
        </Panel>
      </Page>
    )

  return (
    <Page title="Pembayaran Online" crumbs={CRUMBS}>
      {!enabled ? (
        <Panel>
          <Empty kind="qris" title="Pembayaran online belum tersedia">
            Layanan pembayaran belum dinyalakan di server ini. Hubungi bantuan UMKMall bila Anda ingin memakainya.
          </Empty>
        </Panel>
      ) : accounts.length === 0 ? (
        <Panel>
          <Empty kind="qris" title="Belum ada layanan pembayaran">
            Belum ada layanan pembayaran yang bisa dipakai di sini ({modeLabel(mode ?? '')}).
          </Empty>
        </Panel>
      ) : (
        accounts.map((a) => <AccountView key={a.provider} account={a} help={help} />)
      )}
      {/* R7-a3-01: always a way to reach help: WhatsApp when the number is set, else the help page. R8 r8-o-04: a
          rejected account has its own help button, so this line is not repeated under it. */}
      {!accounts.some((a) => a.status === 'rejected') && (
        <p className="text-sm text-default-secondary">
          Bingung di salah satu langkah?{' '}
          <a href={helpUrl ?? help.page} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-default-brand underline">
            {helpUrl ? 'Tanya bantuan lewat WhatsApp' : 'Buka halaman bantuan UMKMall'}
          </a>
          {help.whatsapp && <span> ({helpNumberText(help.whatsapp)})</span>}
        </p>
      )}
    </Page>
  )
}

type Failed = OnlineFailure | undefined

/** Opens the gateway's page in a new tab. The tab is opened inside the click (a later one is blocked as a pop-up). */
async function openHosted(provider: string, onFail: (f: OnlineFailure) => void): Promise<boolean> {
  const tab = window.open('', '_blank')
  const res = await verificationLink({ data: provider }).catch(
    (): OnlineFailure => ({ ok: false, status: 0, error: 'Tidak bisa terhubung' }),
  )
  const url = res.ok ? safeHostedUrl(res.data.url) : null
  if (res.ok && url && tab) {
    tab.opener = null
    tab.location.href = url
    return true
  }
  tab?.close()
  onFail(res.ok ? { ok: false, status: tab ? 502 : 0, error: tab ? 'Alamat verifikasi tidak valid' : 'Tab baru diblokir peramban' } : res)
  return false
}

function AccountView({ account, help }: { account: MerchantAccount; help: HelpContact }) {
  const router = useRouter()
  const view = statusView(account.status)
  const [busy, setBusy] = useState<'sync' | 'link' | null>(null)
  const lock = useRef(false) // a double tap arrives before `busy` re-renders
  const rejectedHelp = helpLink(help, rejectedHelpText(account))

  const fail = (f: unknown, action: string, retry?: () => void) =>
    showError(f, { action, retry, fallback: 'Aksi ini belum berhasil.' }, describeOnlineError)

  async function sync() {
    if (lock.current) return
    lock.current = true
    setBusy('sync')
    const res = await syncOnline({ data: account.provider }).catch((): OnlineFailure => ({ ok: false, status: 0, error: '' }))
    lock.current = false
    setBusy(null)
    if (!res.ok) return fail(res, 'memeriksa status', () => void sync())
    notifySuccess(`Status diperbarui: ${statusView(res.data.status).label}`)
    await router.invalidate()
  }

  const byInvite = verifiesByInvite(account)

  async function hosted() {
    if (lock.current) return
    lock.current = true
    setBusy('link')
    let failed: Failed
    await openHosted(account.provider, (f) => (failed = f))
    lock.current = false
    setBusy(null)
    if (failed) fail(failed, 'membuka halaman verifikasi', () => void hosted())
  }

  return (
    <div className="flex flex-col gap-4">
      <Panel className="flex flex-col gap-3 p-4 md:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold text-default-primary">Status</h2>
          <Badge color={view.tone}>
            {view.label}
          </Badge>
        </div>
        {/* a3-07: where the owner is in the three steps, and how long the current one usually takes. */}
        <Stepper aria-label="Langkah Pembayaran Online" steps={setupSteps(account.status)} />
        {stepWait(account.status) && <p className="text-sm text-default-secondary">{stepWait(account.status)}</p>}
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm md:grid-cols-[auto_1fr]">
          <dt className="text-default-secondary">Layanan pembayaran</dt>
          <dd className="mb-2 min-w-0 md:mb-0">{providerLabel(account.provider)}</dd>
          <dt className="text-default-secondary">Uang</dt>
          <dd className="min-w-0">
            <Badge color="light">
              {modeLabel(account.mode)}
            </Badge>
          </dd>
        </dl>
      </Panel>

      {account.status === 'not_submitted' && <DraftForm account={account} />}

      {account.status === 'submitted' && (
        <Panel className="flex flex-col gap-3 p-4 md:p-6">
          <Alert variant="warning">Menunggu pemeriksaan data oleh layanan pembayaran. Data tidak bisa diubah sementara ini.</Alert>
          {byInvite ? (
            <p className="text-sm text-default-secondary">
              Langkah Anda: buka email undangan dari {providerLabel(account.provider)}
              {account.profile.email ? ` di ${account.profile.email}` : ''}, lalu lengkapi KTP, dokumen usaha, dan rekening
              tujuan pencairan di halaman yang dibuka dari email itu. Belum ada di kotak masuk? Periksa folder spam.
            </p>
          ) : (
            <p className="text-sm text-default-secondary">
              Langkah Anda: lengkapi KTP, dokumen usaha, dan rekening tujuan pencairan di halaman layanan pembayaran.
              {account.profile.email ? ` Undangan juga dikirim ke ${account.profile.email}.` : ''}
            </p>
          )}
          <p className="text-xs text-default-secondary">
            Status diperbarui sendiri saat layanan pembayaran menjawab.
            {account.lastSyncedAt ? ` Terakhir dicek ${dateTime(account.lastSyncedAt)}.` : ''}
          </p>
          <Actions>
            <Button type="outline" color="primary" size="medium" width="auto" isLoading={busy === 'sync'} disabled={busy !== null} onClick={() => void sync()}>
              Cek status
            </Button>
            {!byInvite && (
              <Button type="primary" color="primary" size="medium" width="auto" isLoading={busy === 'link'} disabled={busy !== null} onClick={() => void hosted()}>
                Lanjutkan pengisian data ↗
              </Button>
            )}
          </Actions>
        </Panel>
      )}

      {account.status === 'needs_fix' && (
        <Panel className="flex flex-col gap-3 p-4 md:p-6">
          <Alert variant="warning">
            <b>Alasan dari layanan pembayaran:</b> {account.statusReason ?? 'Ada data yang perlu diperbaiki.'}
          </Alert>
          <p className="text-sm text-default-secondary">
            {byInvite
              ? `Perbaiki di halaman ${providerLabel(account.provider)} yang dibuka dari email mereka, lalu kembali ke sini dan tekan Cek status.`
              : 'Perbaiki di halaman layanan pembayaran, lalu kembali ke sini.'}{' '}
            Anda tidak perlu mengisi ulang data di POS.
          </p>
          <Actions>
            <Button type="outline" color="primary" size="medium" width="auto" isLoading={busy === 'sync'} disabled={busy !== null} onClick={() => void sync()}>
              Cek status
            </Button>
            {!byInvite && (
              <Button type="primary" color="primary" size="medium" width="auto" isLoading={busy === 'link'} disabled={busy !== null} onClick={() => void hosted()}>
                Perbaiki data ↗
              </Button>
            )}
          </Actions>
        </Panel>
      )}

      {account.status === 'rejected' && (
        <Panel className="flex flex-col gap-3 p-4 md:p-6">
          <Alert variant="danger">
            <b>Alasan dari layanan pembayaran:</b> {account.statusReason ?? 'Pengajuan tidak dapat diverifikasi.'}
          </Alert>
          <h3 className="font-semibold text-default-primary">Langkah berikutnya</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-default-secondary">
            {REJECTED_NEXT_STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {help.whatsapp && (
            <p className="text-sm text-default-primary">
              Nomor WhatsApp bantuan UMKMall: <span className="font-semibold">{helpNumberText(help.whatsapp)}</span>
            </p>
          )}
          <p className="text-xs text-default-secondary">
            Pengajuan ini tidak bisa diajukan ulang dari POS.
            {account.lastSyncedAt ? ` Terakhir dicek ${dateTime(account.lastSyncedAt)}.` : ''}
          </p>
          <Actions>
            <Button type="outline" color="primary" size="medium" width="auto" isLoading={busy === 'sync'} disabled={busy !== null} onClick={() => void sync()}>
              Cek status
            </Button>
            <Button type="primary" color="primary" size="medium" width="auto" asChild>
              <a href={rejectedHelp.href} target="_blank" rel="noopener noreferrer">
                {rejectedHelp.label}
              </a>
            </Button>
          </Actions>
        </Panel>
      )}

      {account.status === 'suspended' && (
        <Panel className="flex flex-col gap-3 p-4 md:p-6">
          <Alert variant="danger">
            <b>Alasan:</b> {account.statusReason ?? 'Akun dibekukan oleh layanan pembayaran.'}
          </Alert>
          <p className="text-sm text-default-secondary">
            QRIS dan VA tidak muncul di kasir sampai penangguhan dicabut. Uang tunai, transfer, EDC, dan QRIS statis
            tetap bisa dipakai.
          </p>
          <Actions>
            <Button type="outline" color="primary" size="medium" width="auto" isLoading={busy === 'sync'} disabled={busy !== null} onClick={() => void sync()}>
              Cek status
            </Button>
          </Actions>
        </Panel>
      )}

      {account.status === 'verified' && <Alert variant="success">Verifikasi lolos. Langkah terakhir: nyalakan metode yang ingin dipakai di kasir.</Alert>}

      {(canSwitchMethods(account.status) || account.status === 'suspended') && <Methods account={account} />}
    </div>
  )
}

const Actions = ActionRow

/**
 * a3-08: the till's payment method of a gateway method, made when it does not exist yet. True when one was made; a
 * failure leaves the switch on and the owner can still add the method in Metode pembayaran.
 */
async function ensureTillMethod(method: string): Promise<boolean> {
  try {
    const rows = (await listResource({ data: { resource: 'payment-methods' } })) as unknown as PaymentMethod[]
    if (rows.some((m) => m.kind === 'online' && m.gatewayMethod === method)) return false
    const res = await saveResource({
      data: { resource: 'payment-methods', body: { name: methodLabel(method), kind: 'online', gatewayMethod: method } },
    })
    return res.ok
  } catch (e) {
    if (isRedirect(e)) throw e
    return false
  }
}

function Methods({ account }: { account: MerchantAccount }) {
  const router = useRouter()
  const confirm = useConfirm()
  const [busyMethod, setBusyMethod] = useState<string | null>(null)
  const unlocked = canSwitchMethods(account.status)

  async function change(method: string, enabled: boolean): Promise<OnlineFailure | void> {
    setBusyMethod(method)
    const res = await setOnlineMethod({ data: { provider: account.provider, method, enabled } }).catch(
      (): OnlineFailure => ({ ok: false, status: 0, error: '' }),
    )
    if (!res.ok) {
      setBusyMethod(null)
      return res
    }
    // a3-08: switching a method on also gives the till its payment method, so the owner does not add it by hand.
    const added = enabled ? await ensureTillMethod(method) : false
    setBusyMethod(null)
    notifySuccess(
      enabled
        ? `${methodLabel(method)} menyala di kasir${added ? ' dan ditambahkan ke Metode pembayaran' : ''}`
        : `${methodLabel(method)} dimatikan`,
    )
    await router.invalidate()
  }

  function toggle(method: string, enabled: boolean) {
    if (enabled) {
      void change(method, true).then((f) => f && showError(f, { action: `menyalakan ${methodLabel(method)}`, retry: () => toggle(method, true) }, describeOnlineError))
      return
    }
    confirm.ask(
      `Matikan ${methodLabel(method)}?`,
      async () => {
        const f = await change(method, false)
        if (f) return { ...f, status: f.status || 0 }
      },
      {
        body: `Pembayaran ${methodLabel(method)} yang sedang menunggu tetap diselesaikan. Kasir tidak bisa memilih ${methodLabel(method)} untuk penjualan baru. Anda bisa menyalakannya lagi kapan saja.`,
        label: 'Matikan',
        action: `mematikan ${methodLabel(method)}`,
      },
    )
  }

  return (
    <Panel className="flex flex-col">
      <h2 className="border-b border-border-light p-4 font-semibold text-default-primary">Metode pembayaran</h2>
      {account.methods.length === 0 ? (
        <Empty kind="qris" title="Belum ada metode">Layanan ini belum punya metode yang bisa dinyalakan.</Empty>
      ) : (
        <ul className="divide-y divide-border-light">
          {account.methods.map((m) => (
            <li key={m.method} className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="font-medium text-default-primary">{methodLabel(m.method)}</p>
                <p className="text-sm text-default-secondary">{methodHint(m, account.status)}</p>
                {isTestMethod(m.method) && (
                  <p className="mt-1 flex items-start gap-1 text-sm text-default-warning">
                    <Icon name="alert-circle" className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {TEST_METHOD_WARNING}
                  </p>
                )}
              </div>
              {/* R7-a3-03: the name shows once, on the left; the switch keeps it as its accessible name only. */}
              <Switch
                className="shrink-0"
                label={<span className="sr-only">{methodLabel(m.method)}</span>}
                checked={unlocked && m.enabled}
                disabled={!unlocked}
                loading={busyMethod === m.method}
                onCheckedChange={(on) => toggle(m.method, on)}
              />
            </li>
          ))}
        </ul>
      )}
      <p className="border-t border-border-light p-4 text-xs text-default-secondary">
        {account.status === 'verified'
          ? 'Status menjadi Aktif saat minimal satu metode menyala.'
          : 'Metode yang menyala muncul di kasir. Mematikan metode tidak membatalkan pembayaran yang sedang menunggu.'}
      </p>
      {confirm.dialog}
    </Panel>
  )
}

/** The short draft: four fields and the terms. KTP, business documents and bank account are filled on the gateway's page. */
function DraftForm({ account }: { account: MerchantAccount }) {
  const router = useRouter()
  const [form, setForm] = useState<DraftForm>(() => draftOf(account))
  const [errors, setErrors] = useState<DraftErrors>({})
  const [busy, setBusy] = useState<'draft' | 'submit' | null>(null)
  const lock = useRef(false)
  const editable = canEditDraft(account.status)

  const set = <K extends keyof DraftForm>(k: K, v: DraftForm[K]) => {
    setForm((f) => ({ ...f, [k]: v }))
    setErrors((e) => ({ ...e, [k]: undefined }))
  }

  /** Server's per-field messages go under their inputs; returns true when it did. */
  function place(res: OnlineFailure): boolean {
    const map: Record<string, keyof DraftForm> = { businessType: 'businessType', businessName: 'businessName', email: 'email', phone: 'phone', termsAccepted: 'terms' }
    const placed: DraftErrors = {}
    for (const [path, message] of Object.entries(res.errors ?? {})) if (map[path]) placed[map[path]] = message
    setErrors(placed)
    return Object.keys(placed).length > 0
  }

  async function saveDraft(): Promise<OnlineFailure | undefined> {
    const res = await saveOnlineDraft({ data: { provider: account.provider, form } }).catch(
      (): OnlineFailure => ({ ok: false, status: 0, error: '' }),
    )
    return res.ok ? undefined : res
  }

  async function onSaveDraft() {
    if (lock.current) return
    const e = draftErrors(form)
    setErrors(e)
    if (Object.keys(e).length) return
    lock.current = true
    setBusy('draft')
    const failed = await saveDraft()
    lock.current = false
    setBusy(null)
    if (failed) {
      place(failed)
      return showError(failed, { action: 'menyimpan draf', retry: () => void onSaveDraft() }, describeOnlineError)
    }
    notifySuccess('Draf tersimpan')
    await router.invalidate()
  }

  async function onSubmit() {
    if (lock.current) return
    const e = submitErrors(form)
    setErrors(e)
    if (Object.keys(e).length) return
    lock.current = true
    setBusy('submit')
    // The draft first (it is what is submitted); if only the submit fails, the draft stays saved.
    const failed =
      (await saveDraft()) ??
      (await submitOnline({ data: account.provider })
        .then((r) => (r.ok ? undefined : r))
        .catch((): OnlineFailure => ({ ok: false, status: 0, error: '' })))
    lock.current = false
    setBusy(null)
    if (failed) {
      place(failed)
      return showError(failed, { action: 'mengajukan Pembayaran Online', retry: () => void onSubmit() }, describeOnlineError)
    }
    notifySuccess('Pengajuan terkirim. Lanjutkan isi data di halaman layanan pembayaran')
    await router.invalidate()
  }

  return (
    <Panel className="flex flex-col gap-4 p-4 md:p-6">
      <Alert variant="info">
        Daftarkan toko agar pelanggan bisa membayar dengan QRIS dinamis dan nomor bayar (VA). Tidak ada komisi UMKMall;
        toko hanya membayar biaya layanan pembayaran.
      </Alert>
      <form
        noValidate
        onSubmit={(ev) => {
          ev.preventDefault()
          void onSubmit()
        }}
        className="flex flex-col gap-4"
      >
        <div className="grid gap-4 md:max-w-3xl md:grid-cols-2">
          <Select
            label={<RequiredLabel>Jenis usaha</RequiredLabel>}
            options={BUSINESS_TYPES}
            value={form.businessType}
            onValueChange={(v) => set('businessType', v)}
            placeholder="Pilih jenis usaha"
            error={errors.businessType}
            disabled={!editable}
          />
          <TextField
            label="Nama usaha"
            value={form.businessName}
            onChange={(e) => set('businessName', e.target.value)}
            maxLength={120}
            required
            error={errors.businessName}
            disabled={!editable}
          />
          <TextField
            label="Email penanggung jawab"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={form.email}
            onChange={(e) => set('email', e.target.value)}
            maxLength={254}
            required
            error={errors.email}
            disabled={!editable}
          />
          <TextField
            label="Nomor HP penanggung jawab"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={form.phone}
            onChange={(e) => set('phone', e.target.value)}
            maxLength={24}
            required
            error={errors.phone}
            disabled={!editable}
          />
        </div>
        <CheckBox
          label="Saya setuju dengan syarat UMKMall"
          checked={form.terms}
          onChange={(e) => set('terms', e.target.checked)}
          error={errors.terms}
        />
        <p className="text-xs text-default-secondary">
          KTP, dokumen usaha, dan rekening diisi di halaman layanan pembayaran di langkah berikutnya. POS tidak menerimanya.
          Isian bisa disimpan sebagai draf.
        </p>
        <Actions>
          <Button htmlType="button" type="outline" color="primary" size="medium" width="auto" isLoading={busy === 'draft'} disabled={busy !== null} onClick={() => void onSaveDraft()}>
            Simpan draf
          </Button>
          <Button htmlType="submit" type="primary" color="primary" size="medium" width="auto" isLoading={busy === 'submit'} disabled={busy !== null}>
            Ajukan
          </Button>
        </Actions>
      </form>
    </Panel>
  )
}
