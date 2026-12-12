import { Alert, Button, Icon, Spinner, TextField } from '@lapak/ui/primitives'
import { Card } from '@lapak/ui/compositions'
import { homeAfterSignIn } from './-home'
import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { Delete } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { notifySuccess, showError } from '@/lib/feedback'
import { keepOtherDevice, otherDeviceNote } from './-other-device'
import { loadPicker, myPermissions, pinSignIn } from '../staf/-api'
import { clearOfflineCaches } from '@/lib/scoped-store'
import { forgetTillCopy } from '@/lib/offline-shell'
import { PAIR_MENU_LABEL } from '@/lib/pairing'
import { PairingScreen } from './-pairing-screen'
import { pinKeyOf } from './-pin-keys'
import { filterStaff, PICKER_SEARCH_AFTER, recentCashierIds, recentFirst, rememberCashier } from './-picker'
import { deviceStore, tabStore } from '@/lib/outbox'
import { SignInBackdrop } from '@/components/sign-in-backdrop'

// Cashier sign-in on a bound device (U4, POS-only): pick your name, enter your PIN. Full-screen, no shell.
export const Route = createFileRoute('/kasir/masuk')({
  // UMK-1969: `berakhir=1` is set when a cashier's session ended (the 401 redirect of api.server.ts).
  validateSearch: (s: Record<string, unknown>): { berakhir?: 1 } => (s.berakhir ? { berakhir: 1 } : {}),
  loader: () => loadPicker(),
  component: CashierSignIn,
  pendingComponent: () => (
    <Screen>
      <Spinner label="Memuat" />
    </Screen>
  ),
  errorComponent: ({ error }) => (
    <Screen title="Daftar kasir belum bisa dimuat">
      <p className="text-sm text-default-secondary">
        {(error instanceof Error && error.message) || 'Coba muat ulang sebentar lagi.'}
      </p>
    </Screen>
  ),
})

function Screen({ title, children, ownerLink = true }: { title?: string; children: ReactNode; ownerLink?: boolean }) {
  const ended = Route.useSearch().berakhir === 1
  return (
    <SignInBackdrop className="py-8">
      <Card variant="outlined" padding="large" className="flex w-full max-w-md flex-col items-center gap-5 bg-default-primary text-center shadow-xl">
        {ended && (
          <Alert variant="warning" size="small" className="w-full text-left">
            Sesi Anda berakhir. Demi keamanan, masuk lagi dengan PIN. Keranjang Anda tetap ada.
          </Alert>
        )}
        {title && <h1 className="text-2xl font-bold text-default-primary">{title}</h1>}
        {children}
        {/* A POST to /keluar first: a cashier who is still signed in on this device is signed out, so the owner's
            sign-in page opens instead of the cashier's dashboard (a 403 page). */}
        {ownerLink && (
          <form method="post" action="/keluar" onSubmit={() => clearOfflineCaches()}>
            <input type="hidden" name="ke" value="masuk" />
            <button type="submit" className="min-h-11 text-sm text-default-secondary hover:text-default-brand">
              Masuk sebagai pemilik toko
            </button>
          </form>
        )}
      </Card>
    </SignInBackdrop>
  )
}

function CashierSignIn() {
  const picker = Route.useLoaderData()
  const [staffId, setStaffId] = useState<string>()
  const [q, setQ] = useState('')
  const [recent, setRecent] = useState<string[]>([])
  // R7-a9-01: on a slow network the field is typed in before the page is interactive. The box is uncontrolled
  // (`defaultValue`), so hydration leaves those letters alone, and they are read into the state once hydrated.
  useEffect(() => {
    setRecent(recentCashierIds(deviceStore())) // after hydration: the server has no device storage to read
  }, [])
  // R9-a9-02: read after EVERY render, not only the first: the box may be mounted by a later render than the first
  // effect (the screen waits for its data), and letters typed before that must still filter. Equal values do nothing.
  useEffect(() => {
    const typed = document.querySelector<HTMLInputElement>('input[aria-label="Cari nama"]')?.value ?? ''
    if (typed !== q) setQ(typed)
  })

  // A device with no store shows a pairing code (UMK-2022); the owner enters it on their own signed-in device.
  if (!picker.bound)
    return (
      <Screen>
        <PairingScreen />
      </Screen>
    )
  if (picker.staff.length === 0)
    return (
      // F1-04: a solo owner pairs their own phone and finds no cashier to pick. Signing in as the owner here is the
      // way to sell; a cashier comes later, once the owner adds staff.
      <Screen title="HP ini sudah terpasang" ownerLink={false}>
        <div className="flex flex-col gap-2 text-left text-sm text-default-secondary">
          <p>Toko ini belum punya kasir.</p>
          <p>
            <b className="text-default-primary">Jualan sendiri?</b> Masuk sebagai pemilik di HP ini, lalu langsung jualan.
          </p>
          <p>
            <b className="text-default-primary">Mau ada kasir?</b> Di HP pemilik, buka Pengaturan, {PAIR_MENU_LABEL}, Tambah staf.
            Setelah itu kasir masuk di sini dengan PIN.
          </p>
        </div>
        <form method="post" action="/keluar" className="w-full" onSubmit={() => clearOfflineCaches()}>
          <input type="hidden" name="ke" value="masuk" />
          <Button htmlType="submit" type="primary" color="primary" size="large" className="w-full">
            Masuk sebagai pemilik
          </Button>
        </form>
      </Screen>
    )

  const chosen = picker.staff.find((s) => s.id === staffId)
  const shown = filterStaff(recentFirst(picker.staff, recent), q)
  if (!chosen)
    return (
      <Screen title="Siapa yang berjaga?">
        {picker.staff.length > PICKER_SEARCH_AFTER && (
          <TextField aria-label="Cari nama" type="search" placeholder="Cari nama" defaultValue={q} onChange={(e) => setQ(e.target.value)} className="w-full" />
        )}
        {shown.length === 0 && <p className="text-sm text-default-secondary">Tidak ada kasir bernama “{q.trim()}”.</p>}
        <ul className="grid w-full grid-cols-2 gap-3">
          {shown.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => setStaffId(s.id)}
                className="flex w-full flex-col items-center gap-2 rounded-xl border border-border-light p-4 font-medium text-default-primary hover:border-default-brand hover:bg-weak-brand"
              >
                <span className="flex size-10 items-center justify-center rounded-full bg-weak-brand text-default-brand">
                  <Icon name="user" className="size-5" aria-hidden />
                </span>
                {s.name}
              </button>
            </li>
          ))}
        </ul>
      </Screen>
    )
  return <PinPad staff={chosen} onBack={() => setStaffId(undefined)} />
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'hapus', '0', 'masuk'] as const

function PinPad({ staff, onBack }: { staff: { id: string; name: string }; onBack: () => void }) {
  const navigate = useNavigate()
  const router = useRouter()
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [lockedFor, setLockedFor] = useState(0)

  useEffect(() => {
    if (lockedFor <= 0) return
    const t = setTimeout(() => setLockedFor((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [lockedFor])

  async function submit() {
    if (pin.length < 4 || busy || lockedFor > 0) return
    setBusy(true)
    setError(undefined)
    const res = await pinSignIn({ data: { staffId: staff.id, pin } }).catch(() => ({
      ok: false as const,
      error: 'Gagal masuk, coba lagi.',
      retryAfter: undefined,
      status: 0,
      code: undefined,
    }))
    setBusy(false)
    setPin('')
    if (res.ok) {
      await forgetTillCopy() // the offline /kasir copy of whoever used this device before
      rememberCashier(deviceStore(), staff.id)
      keepOtherDevice(tabStore(), res.otherDevice)
      notifySuccess(`Selamat bertugas, ${staff.name}.${otherDeviceNote(res.otherDevice)}`)
      await router.invalidate() // the shell's "who is signed in" is cached at the root
      const permissions = await myPermissions().catch(() => null)
      return navigate({ to: homeAfterSignIn(permissions) })
    }
    setError(res.error)
    showError(res, 'masuk')
    if (res.retryAfter) setLockedFor(res.retryAfter)
  }

  function press(k: (typeof KEYS)[number]) {
    // The keypad buttons are disabled while busy or locked; the hardware keyboard must obey the same rule.
    if (busy || lockedFor > 0) return
    if (k === 'hapus') return setPin((p) => p.slice(0, -1))
    if (k === 'masuk') return void submit()
    setPin((p) => (p.length < 8 ? p + k : p))
  }

  // A hardware keyboard works too: digits, Backspace, Enter.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = pinKeyOf({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, repeat: e.repeat, target: e.target as HTMLElement | null })
      if (k) press(k as (typeof KEYS)[number])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const message = lockedFor > 0 ? `Terlalu banyak PIN salah. Coba lagi dalam ${lockedFor} detik.` : error

  return (
    <Screen>
      <Button type="text" color="primary" size="small" width="auto" className="min-h-11 self-start" onClick={onBack}>
        <Icon name="arrow-left" className="size-4" aria-hidden /> Ganti kasir
      </Button>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold text-default-primary">Halo, {staff.name}</h1>
        <p className="text-sm text-default-secondary">Masukkan PIN Anda</p>
      </div>
      <div className="flex h-4 gap-2" role="status" aria-label={`${pin.length} angka dimasukkan`}>
        {Array.from({ length: Math.max(pin.length, 4) }, (_, i) => (
          <span key={i} className={`size-3 rounded-full ${i < pin.length ? 'bg-default-brand' : 'bg-weak-neutral'}`} />
        ))}
      </div>
      {message && (
        <Alert variant="danger" className="w-full text-left">
          {message}
        </Alert>
      )}
      <div className="grid w-full max-w-xs grid-cols-3 gap-3">
        {KEYS.map((k) => (
          <Button
            key={k}
            type={k === 'masuk' ? 'primary' : 'outline'}
            color={k === 'masuk' ? 'primary' : 'light'}
            size="large"
            className="h-16 text-xl"
            aria-label={k === 'hapus' ? 'Hapus angka' : undefined}
            isLoading={k === 'masuk' && busy}
            disabled={busy || lockedFor > 0 || (k === 'masuk' && pin.length < 4)}
            onClick={() => press(k)}
          >
            {k === 'masuk' ? 'Masuk' : k === 'hapus' ? <Delete className="size-5" aria-hidden /> : k}
          </Button>
        ))}
      </div>
    </Screen>
  )
}
