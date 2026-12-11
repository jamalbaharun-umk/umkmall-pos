import { Dialog } from '@umkmall/ui'
import { Alert, Button, Skeleton, Switch } from '@umkmall/ui/primitives'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ActionRow } from '@/components/action-row'
import { Empty, Page, Panel } from '@/components/page'
import { describeError, notifySuccess, showError, type ErrorDescription } from '@/lib/feedback'
import { PinField } from '../kasir/-approver-fields'
import { loadOwnPin, type OwnPin } from '../kasir/-online-api'
import { lockText } from '../kasir/-void-helpers'
import { loadAgentStatus, setAgentAccess, setAgentWrite, type AgentStatus, type WriteAnswer } from './-asisten-api'
import {
  lastText,
  linkText,
  NEVER,
  PIN_TEXT,
  READ_OFF_TOAST,
  READ_ON_TOAST,
  READ_TEXT,
  READ_TITLE,
  todayText,
  WRITE_CAN,
  WRITE_OFF_TOAST,
  WRITE_ON_TOAST,
  WRITE_TITLE,
} from './-asisten'

// "Asisten UMKMall" (UMK-2171 design 64, V3-06 design 67): the owner's two switches for UMKMall's agent, "Membaca" and
// "Mencatat", and what it did today. Each switch saves at once. Mencatat on is confirmed and then needs the owner's
// PIN, every time; turning anything off needs neither. Every action the agent takes is in "Log aktivitas".
export const Route = createFileRoute('/pengaturan/asisten')({
  loader: () => loadAgentStatus().catch((): AgentStatus => ({ ok: false, status: 0 })),
  pendingComponent: AgentLoading,
  component: AgentScreen,
})

const crumbs = [{ label: 'Pengaturan', to: '/pengaturan' }, { label: 'Asisten UMKMall' }]
const NOT_CHANGED = { title: 'Akses asisten belum berubah', fallback: 'Saklar tetap seperti semula.' }

function AgentLoading() {
  return (
    <Page title="Asisten UMKMall" crumbs={crumbs}>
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

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm text-default-secondary">
      {items.map((i) => (
        <li key={i}>{i}</li>
      ))}
    </ul>
  )
}

/**
 * g67d-01: the confirm lists scroll inside the dialog on a short screen (360x640, 640x360) so the buttons stay in reach;
 * while more is below, a line under the list says so and a rule marks where it is cut.
 */
function ScrollList({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const check = () => setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 4)
    check()
    el.addEventListener('scroll', check, { passive: true })
    // The dialog opens and the window turns: the box's own size changes, so watch that, not only the window.
    const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check)
    seen?.observe(el)
    return () => {
      el.removeEventListener('scroll', check)
      seen?.disconnect()
    }
  }, [])
  return (
    <div className="flex flex-col gap-2">
      <div
        ref={box}
        tabIndex={more ? 0 : undefined}
        aria-label={more ? 'Daftar izin, bisa digulir' : undefined}
        className={`flex max-h-[calc(100dvh-20rem)] min-h-20 flex-col gap-4 overflow-y-auto ${more ? 'border-b border-default-primary pb-2' : ''}`}
      >
        {children}
      </div>
      {more && <p className="text-xs text-default-secondary">Gulir daftar ini untuk melihat semuanya.</p>}
    </div>
  )
}

function AgentScreen() {
  const status = Route.useLoaderData()
  const router = useRouter()
  const [busy, setBusy] = useState<'read' | 'write' | null>(null)
  // g67-06: the state pos-api just saved. The switch moves to it with the toast, and both switches stay locked until
  // the page's own data says the same (a refetch can land well after its promise resolves on a slow line).
  const [saved, setSaved] = useState<{ read?: boolean; write?: boolean } | null>(null)
  const loaded = status.ok ? { read: status.read, write: status.write } : null
  useEffect(() => {
    if (!saved || !loaded) return
    if ((saved.read ?? loaded.read) === loaded.read && (saved.write ?? loaded.write) === loaded.write) {
      setSaved(null)
      setBusy(null)
    }
  }, [saved, loaded?.read, loaded?.write])
  // Never locked for good: a refetch that brings another state (changed elsewhere) releases the switches after 10 s.
  useEffect(() => {
    if (!saved) return
    const t = window.setTimeout(() => {
      setSaved(null)
      setBusy(null)
    }, 10_000)
    return () => window.clearTimeout(t)
  }, [saved])
  const done = (next: { read?: boolean; write?: boolean }, toast: string) => {
    setSaved(next)
    notifySuccess(toast)
    void router.invalidate()
  }
  const [step, setStep] = useState<'confirm' | 'pin' | null>(null)
  const writeSwitch = useRef<HTMLButtonElement>(null)
  // g67-13: closing a dialog without a change puts focus back on the Mencatat switch.
  const cancel = () => {
    setStep(null)
    window.setTimeout(() => writeSwitch.current?.focus(), 0)
  }

  if (!status.ok)
    return (
      <Page title="Asisten UMKMall" crumbs={crumbs}>
        <Panel>
          {status.status === 403 ? (
            // g67L-04: `data-forbidden` keeps the screen's guide from opening over the refusal.
            <div data-forbidden="">
              <Empty kind="lock" title="Hanya pemilik toko yang bisa mengatur asisten" />
            </div>
          ) : (
            <Empty kind="error"
              title="Status asisten belum bisa dimuat"
              action={
                <Button type="outline" color="primary" width="auto" onClick={() => void router.invalidate()}>
                  Coba lagi
                </Button>
              }
            >
              Periksa koneksi internet, lalu coba lagi.
            </Empty>
          )}
        </Panel>
      </Page>
    )

  const read = saved?.read ?? status.read
  const write = saved?.write ?? status.write
  const { today } = status

  async function setRead(next: boolean) {
    if (busy) return
    setBusy('read')
    const res = await setAgentAccess({ data: { enabled: next } }).catch(() => ({ ok: false, status: 0 }))
    if (!res.ok) {
      setBusy(null)
      return showError(res, { action: next ? 'menyalakan Membaca' : 'mematikan Membaca', ...NOT_CHANGED, retry: () => void setRead(next) })
    }
    // g67c-01: pos-api turns Mencatat off with Membaca, so the switch shows it at once instead of after the refetch.
    done(next ? { read: true } : { read: false, write: false }, next ? READ_ON_TOAST : READ_OFF_TOAST)
  }

  async function writeOff() {
    if (busy) return
    setBusy('write')
    const res = await setAgentWrite({ data: { enabled: false } }).catch((): WriteAnswer => ({ ok: false, status: 0 }))
    if (!res.ok) {
      setBusy(null)
      return showError(res, { action: 'mematikan Mencatat', ...NOT_CHANGED, retry: () => void writeOff() })
    }
    done({ write: false }, WRITE_OFF_TOAST)
  }

  return (
    <Page title="Asisten UMKMall" crumbs={crumbs}>
      <Panel className="flex flex-col gap-5 p-4 md:p-6">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold text-default-primary">Akses asisten</h2>
          <p className="text-sm text-default-secondary">{linkText(read, write)}</p>
        </div>
        <div className="flex max-w-xl flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Switch
              label={READ_TITLE}
              checked={read}
              loading={busy === 'read'}
              disabled={busy !== null}
              onCheckedChange={(on) => void setRead(on)}
            />
            <p className="pl-14 text-sm text-default-secondary">{READ_TEXT}</p>
          </div>
          <div className="flex flex-col gap-1">
            <Switch
              ref={writeSwitch}
              label={WRITE_TITLE}
              checked={write}
              loading={busy === 'write'}
              disabled={busy !== null}
              onCheckedChange={(on) => (on ? setStep('confirm') : void writeOff())}
            />
            <div className="pl-14">
              <Bullets items={WRITE_CAN} />
            </div>
          </div>
        </div>
        <div className="flex max-w-xl flex-col gap-1 rounded-[12px] bg-default-secondary p-4">
          <p className="text-sm font-medium text-default-primary">Selalu dilarang</p>
          <Bullets items={NEVER} />
        </div>
        {today ? (
          <div className="flex flex-col gap-1 text-sm">
            <p className="font-medium text-default-primary">{todayText(today.count)}</p>
            {today.last && <p className="text-default-secondary">{lastText(today.last, today.timezone)}</p>}
          </div>
        ) : (
          <p className="text-sm text-default-secondary">Aksi hari ini belum bisa dimuat. Lihat di Log aktivitas.</p>
        )}
        <div>
          <Button asChild type="outline" color="light" width="auto">
            <Link to="/pengaturan/log-aktivitas" search={{ group: 'agent', period: '1' }}>
              Lihat aksinya
            </Link>
          </Button>
        </div>
      </Panel>
      <Dialog open={step === 'confirm'} onOpenChange={(o) => !o && cancel()} title="Izinkan asisten mencatat?" size="small" centered>
        <div className="flex flex-col gap-4 px-6 pt-2 pb-6">
          {/* g67-01: on a 360x640 phone the lists scroll; the buttons stay inside the panel, always in reach (16rem left Batal 4 px past it). */}
          <ScrollList>
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-default-primary">Asisten boleh</p>
              <Bullets items={WRITE_CAN} />
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-default-primary">Asisten tidak boleh</p>
              <Bullets items={NEVER} />
            </div>
            {!read && <Alert variant="info" size="small">{READ_TITLE} ikut menyala.</Alert>}
          </ScrollList>
          <ActionRow>
            <Button type="outline" color="light" width="auto" onClick={cancel}>
              Batal
            </Button>
            <Button width="auto" onClick={() => setStep('pin')}>
              Lanjut dengan PIN
            </Button>
          </ActionRow>
        </div>
      </Dialog>
      <WritePinDialog
        open={step === 'pin'}
        onClose={cancel}
        onDone={async () => {
          setStep(null)
          setBusy('write')
          // Mencatat on turns Membaca on too (pos-api does both).
          done({ read: true, write: true }, WRITE_ON_TOAST)
        }}
      />
    </Page>
  )
}

/**
 * The owner's PIN for "Mencatat" on (the owner PIN flow of the refund retry: same count, lock and words). The PIN lives
 * only in this component's state and is cleared after every try and when the dialog closes.
 */
function WritePinDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const [own, setOwn] = useState<{ s: 'loading' } | { s: 'error' } | { s: 'ready'; pin: OwnPin }>({ s: 'loading' })
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const field = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState(() => Date.now())
  // g67-13: after a wrong PIN, focus goes back to the PIN field.
  const focusPin = () => window.setTimeout(() => field.current?.querySelector('input')?.focus(), 0)

  const loadPinState = () => {
    setOwn({ s: 'loading' })
    loadOwnPin().then(
      (r) => setOwn(r ? { s: 'ready', pin: r } : { s: 'error' }),
      () => setOwn({ s: 'error' }),
    )
  }
  useEffect(() => {
    setPin('')
    setError(undefined)
    if (open) loadPinState()
  }, [open])

  const lockedUntil = own.s === 'ready' ? own.pin.lockedUntil : null
  useEffect(() => {
    if (!lockedUntil) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [lockedUntil])
  const block = own.s !== 'ready' ? null : !own.pin.hasPin ? 'no_pin' : lockText(lockedUntil, now)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (lock.current || block) return
    if (pin.length !== 6) return setError('PIN harus 6 angka')
    lock.current = true
    setBusy(true)
    const res = await setAgentWrite({ data: { enabled: true, pin } }).catch((): WriteAnswer => ({ ok: false, status: 0 }))
    setPin('')
    lock.current = false
    setBusy(false)
    if (res.ok) return onDone()
    if (res.status === 422 && res.code !== 'owner_pin_missing') {
      setError('PIN salah. Periksa PIN pemilik lalu coba lagi.')
      loadPinState()
      focusPin()
      return
    }
    if (res.status === 429 || res.code === 'owner_pin_missing') loadPinState()
    showError(res, { action: 'mengizinkan asisten mencatat', ...NOT_CHANGED }, describeWriteError)
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()} title="PIN pemilik" size="small" centered>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4 px-6 pt-2 pb-6">
        <p className="text-sm text-default-secondary">{PIN_TEXT}</p>
        {own.s === 'loading' && (
          <p className="text-sm text-default-secondary" role="status">
            Memeriksa PIN pemilik…
          </p>
        )}
        {block === 'no_pin' && (
          <Alert variant="warning" size="small" role="alert">
            Anda belum punya PIN pemilik. Buat dulu di{' '}
            <Link to="/pengaturan/keamanan" search={{ kembali: 'asisten' }} className="underline">
              Pengaturan, Keamanan
            </Link>
            . Setelah disimpan, Anda kembali ke layar ini.
          </Alert>
        )}
        {block && block !== 'no_pin' && (
          <Alert variant="warning" size="small" role="alert">
            {/* g67-07: the owner's own lock says how to unlock, like the refund retry. */}
            PIN pemilik sedang dikunci. {block}. Buka kuncinya dengan kode WhatsApp di{' '}
            <Link to="/pengaturan/keamanan" search={{ kembali: 'asisten' }} className="underline">
              Pengaturan, Keamanan
            </Link>
            .
          </Alert>
        )}
        <div ref={field}>
        <PinField
          label="PIN pemilik (6 angka)"
          disabled={block !== null}
          pin={pin}
          error={error}
          onPin={(v) => {
            setPin(v)
            setError(undefined)
          }}
        />
        </div>
        <ActionRow>
          <Button type="outline" color="light" width="auto" disabled={busy} onClick={onClose}>
            Batal
          </Button>
          <Button width="auto" htmlType="submit" isLoading={busy} disabled={own.s === 'loading' || block !== null}>
            Izinkan mencatat
          </Button>
        </ActionRow>
      </form>
    </Dialog>
  )
}

/**
 * The PIN dialog's failures: the lock keeps pos-api's own sentence, which names Keamanan (g67-07); offline says the
 * PIN was cleared, since it is never kept on screen (g67-10).
 */
function describeWriteError(error: unknown, fallback: string): ErrorDescription {
  const d = describeError(error, fallback)
  const res = error as WriteAnswer
  if (res.status === 429 && res.message) return { ...d, what: res.message, todo: 'Buka kuncinya di Pengaturan, Keamanan, atau tunggu sampai kunci selesai.' }
  if (d.code === 'OFFLINE') return { ...d, todo: 'PIN dihapus dari layar demi keamanan. Cek sinyal, lalu masukkan PIN lagi.' }
  return d
}
