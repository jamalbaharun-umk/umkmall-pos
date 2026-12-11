import { Link, useNavigate } from '@tanstack/react-router'
import { Alert, Badge, Button, Icon, Skeleton } from '@lapak/ui/primitives'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ActionRow } from '@/components/action-row'
import { Panel } from '@/components/page'
import { useIsOwner } from '@/components/shell'
import { notifySuccess, showError } from '@/lib/feedback'
import { dismissAutoPrompt, loadAutoHome, loadAutoSettings, retryAutoMessage, saveAutoSettings } from './-auto-api'
import {
  ALERT_LINKS,
  alertLine,
  costText,
  hourText,
  KIND_TITLE,
  messageText,
  stateText,
  stateTitle,
  type Home,
  type Message,
} from './-auto'

// Design 81 screens 1, 8a, 8b, 9, 11 and 12: Asisten otomatis on the home page. Every signed-in person sees what
// pos-api lets them see (a cashier: stock and kasbon alerts only); a failure here never hides the rest of the page.

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; home: Home }

export function AutoHomeCards() {
  const [state, setState] = useState<State>({ status: 'loading' })
  const load = useCallback(async () => {
    const r = await loadAutoHome().catch(() => null)
    if (!r) return setState({ status: 'error', message: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' })
    // 403: this account has no assistant (a helper at the till); nothing to show.
    if (!r.ok) return setState(r.status === 403 ? { status: 'ready', home: EMPTY } : { status: 'error', message: r.error })
    setState({ status: 'ready', home: r.data })
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  if (state.status === 'loading')
    return (
      <div role="status" aria-label="Memuat asisten otomatis" className="flex flex-col gap-2">
        <Skeleton className="h-24 w-full" />
      </div>
    )
  if (state.status === 'error')
    return (
      <Alert variant="warning" size="small">
        Pesan asisten otomatis belum bisa dimuat.{' '}
        <button type="button" className="min-h-11 font-semibold underline" onClick={() => void load()}>
          Coba lagi
        </button>
      </Alert>
    )
  return <Cards home={state.home} reload={load} />
}

const EMPTY: Home = {
  enabled: false,
  summaryOn: false,
  hour: 7,
  showPrompt: false,
  newCount: 0,
  summary: null,
  alerts: null,
  promo: null,
  quota: null,
}

function Cards({ home, reload }: { home: Home; reload: () => Promise<void> }) {
  const owner = useIsOwner()
  const list = [home.summary, home.alerts, home.promo].filter((m): m is Message => m !== null)
  const waiting = home.enabled && home.summaryOn && !home.summary
  if (!home.showPrompt && list.length === 0 && !waiting && home.newCount === 0) return null
  return (
    <section aria-label="Asisten otomatis" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-default-primary">Asisten otomatis</h2>
        <InboxButton count={home.newCount} />
      </div>
      {home.showPrompt && <PromptCard reload={reload} />}
      <div className="grid gap-3 md:grid-cols-2">
        {list.map((m) => (
          <MessageCard key={m.id} m={m} home={home} owner={owner} reload={reload} />
        ))}
        {waiting && (
          <Card title={KIND_TITLE.summary}>
            <p className="text-sm text-default-secondary">Ringkasan pagi datang pukul {hourText(home.hour)}.</p>
          </Card>
        )}
      </div>
    </section>
  )
}

/** The inbox icon with the count of new messages. */
export function InboxButton({ count }: { count: number }) {
  const label = count > 0 ? `Kotak masuk asisten, ${count} pesan baru` : 'Kotak masuk asisten'
  return (
    <Link
      to="/asisten/otomatis"
      aria-label={label}
      className="relative inline-flex size-11 items-center justify-center rounded-[12px] text-default-brand hover:bg-default-secondary focus-visible:outline-2"
    >
      <Icon name="sparkles" className="size-5" aria-hidden />
      {count > 0 && (
        <span className="absolute right-0.5 top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-default-error px-1 text-xs font-semibold text-white">
          {count > 9 ? '9+' : count}
        </span>
      )}
    </Link>
  )
}

function Card({ title, badge, children }: { title: string; badge?: ReactNode; children: ReactNode }) {
  return (
    <Panel className="flex flex-col gap-2 border-l-4 border-l-default-brand p-4 animate-in fade-in duration-200 motion-reduce:animate-none">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-default-primary">{title}</h3>
        {badge}
      </div>
      {children}
    </Panel>
  )
}

function MessageCard({ m, home, owner, reload }: { m: Message; home: Home; owner: boolean; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const retry = async () => {
    setBusy(true)
    const r = await retryAutoMessage({ data: { id: m.id } }).catch(() => null)
    setBusy(false)
    if (r?.ok && r.data?.status === 'ready') {
      notifySuccess(`${KIND_TITLE[m.kind]} sudah dibuat`)
      return void reload()
    }
    showError(r && !r.ok ? { status: r.status, error: r.error } : null, {
      action: 'membuat pesan asisten',
      title: `${KIND_TITLE[m.kind]} belum bisa dibuat`,
      fallback: 'Asisten belum bisa dihubungi. Kredit tidak terpakai. Coba lagi nanti.',
    })
    void reload()
  }

  if (m.status !== 'ready')
    return (
      <Card title={stateTitle(m)} badge={m.status === 'failed' ? <Badge color="danger">Gagal</Badge> : <Badge color="warning">Dijeda</Badge>}>
        <p className="text-sm text-default-secondary">{stateText(m, home)}</p>
        {m.kind === 'alerts' && m.alerts.length > 0 && <p className="text-sm text-default-primary">{m.alerts.map(alertLine).join(' ')}</p>}
        <div>
          {m.status === 'failed' && owner && (
            <Button type="outline" width="auto" isLoading={busy} disabled={busy} onClick={() => void retry()}>
              Coba lagi
            </Button>
          )}
          {m.status === 'paused' && m.reason === 'quota' && owner && (
            <Button asChild type="outline" width="auto">
              <Link to="/asisten/kuota">Beli kuota</Link>
            </Button>
          )}
          {m.status === 'paused' && m.reason === 'cap' && owner && (
            <Button asChild type="outline" width="auto">
              <Link to="/pengaturan/asisten-otomatis">Naikkan batas</Link>
            </Button>
          )}
        </div>
      </Card>
    )

  const cost = costText(m)
  return (
    <Card
      title={m.kind === 'alerts' ? 'Peringatan' : KIND_TITLE[m.kind]}
      badge={
        m.kind === 'alerts' ? (
          <Badge color="warning">{m.alerts.length} hal</Badge>
        ) : (
          m.isNew && <Badge color="primary">Baru</Badge>
        )
      }
    >
      <p className="text-sm leading-6 text-default-primary">{messageText(m)}</p>
      {m.kind === 'alerts' && (
        <ul className="flex flex-wrap gap-x-4">
          {m.alerts.map((a) => {
            const l = ALERT_LINKS[a.kind]
            return (
              <li key={a.kind}>
                <Link
                  to={l.to}
                  search={l.search as never}
                  params={l.params as never}
                  className="inline-flex min-h-11 items-center text-sm font-semibold text-default-brand hover:underline"
                >
                  {l.label}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {cost ? <span className="text-xs text-default-secondary">{cost}</span> : <span />}
        <Link to="/asisten/otomatis" className="inline-flex min-h-11 items-center text-sm font-semibold text-default-brand hover:underline">
          {m.kind === 'promo' ? 'Lihat draf voucher' : 'Buka'}
        </Link>
      </div>
    </Card>
  )
}

/** Design 81 screen 12: the owner is asked once; everything starts off. */
function PromptCard({ reload }: { reload: () => Promise<void> }) {
  const [busy, setBusy] = useState<'on' | 'later' | null>(null)
  const navigate = useNavigate()
  const later = async () => {
    setBusy('later')
    const r = await dismissAutoPrompt().catch(() => null)
    setBusy(null)
    if (!r?.ok)
      return showError(r && !r.ok ? { status: r.status, error: r.error } : null, {
        action: 'menutup ajakan',
        fallback: 'Coba lagi sebentar lagi.',
      })
    void reload()
  }
  const turnOn = async () => {
    setBusy('on')
    const s = await loadAutoSettings().catch(() => null)
    const r = s?.ok
      ? await saveAutoSettings({ data: { ...s.data, enabled: true, summary: true } }).catch(() => null)
      : s
    setBusy(null)
    if (!r?.ok)
      return showError(r && !r.ok ? { status: r.status, error: r.error } : null, {
        action: 'menyalakan ringkasan pagi',
        title: 'Ringkasan pagi belum menyala',
        fallback: 'Pengaturan tetap seperti semula. Coba lagi.',
      })
    notifySuccess('Ringkasan pagi menyala')
    void reload()
  }
  return (
    <Card title="Nyalakan ringkasan pagi?">
      <p className="text-sm leading-6 text-default-primary">
        Setiap pagi asisten merangkum jualan kemarin. Memakai sekitar 30 kredit per bulan, setara kuota gratis 30 kredit.
        Bila peringatan dan ide promo ikut menyala, perlu kuota dibeli.
      </p>
      <ActionRow>
        <Button type="outline" color="light" width="auto" isLoading={busy === 'later'} disabled={busy !== null} onClick={() => void later()}>
          Nanti saja
        </Button>
        <Button type="outline" width="auto" disabled={busy !== null} onClick={() => void navigate({ to: '/pengaturan/asisten-otomatis' })}>
          Atur dulu
        </Button>
        <Button width="auto" isLoading={busy === 'on'} disabled={busy !== null} onClick={() => void turnOn()}>
          Nyalakan
        </Button>
      </ActionRow>
    </Card>
  )
}
