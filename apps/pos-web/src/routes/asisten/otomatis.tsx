import { createFileRoute, getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { Badge, Button } from '@lapak/ui/primitives'
import { useEffect, useRef, useState } from 'react'
import { StateView } from '@/components/illustration'
import { ListPager } from '@/components/list-pager'
import { Page, PageError, PageLoading, Panel } from '@/components/page'
import { useIsOwner } from '@/components/shell'
import { notifySuccess, showError } from '@/lib/feedback'
import { pageOf, perPageOf, type PageSearch } from '@/lib/paging'
import { rupiah } from '@/lib/rupiah'
import { recordedAs } from './-assistant'
import { loadAutoHome, loadAutoMessages, markAutoSeen, retryAutoMessage } from './-auto-api'
import {
  ALERT_LINKS,
  alertLine,
  costText,
  KIND_TITLE,
  messageText,
  stateText,
  stateTitle,
  weekBars,
  weekLabel,
  type Home,
  type Message,
} from './-auto'
import { DraftCard } from './-draft-card'

// Design 81 screens 2 to 5: "Kotak masuk asisten", every automatic message of the last 60 days that this person may
// see, newest first. Opening the page marks them read.
export const Route = createFileRoute('/asisten/otomatis')({
  validateSearch: (s: Record<string, unknown>): PageSearch => ({ page: pageOf(s.page), perPage: perPageOf(s.perPage) }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [messages, home] = await Promise.all([loadAutoMessages({ data: deps }), loadAutoHome()])
    return { messages, home: home.ok ? home.data : null }
  },
  pendingComponent: () => <PageLoading />,
  errorComponent: PageError,
  component: InboxScreen,
})

const root = getRouteApi('__root__')
const crumbs = [{ label: 'Asisten POS', to: '/asisten' }, { label: 'Kotak masuk' }]

function InboxScreen() {
  const { messages, home } = Route.useLoaderData()
  const go = useNavigate({ from: '/asisten/otomatis' })
  const owner = useIsOwner()
  const seen = useRef(false)
  useEffect(() => {
    if (seen.current || !messages.ok) return
    seen.current = true
    void markAutoSeen().catch(() => undefined)
  }, [messages.ok])

  const settingsLink = owner && (
    <Button asChild type="outline" width="auto">
      <Link to="/pengaturan/asisten-otomatis">Atur asisten otomatis</Link>
    </Button>
  )

  if (!messages.ok)
    return (
      <Page title="Kotak masuk asisten" crumbs={crumbs}>
        <Panel>
          <StateView kind="error" title="Pesan belum bisa dimuat" size="sm">
            {messages.error}
          </StateView>
        </Panel>
      </Page>
    )
  const { items, page, perPage, total } = messages.data
  return (
    <Page title="Kotak masuk asisten" crumbs={crumbs} actions={settingsLink || undefined}>
      {home?.quota && (
        <p className="text-sm text-default-secondary">
          Sisa {home.quota.available} kredit ({home.quota.free} gratis + {home.quota.paid} dibeli). 20 disisakan untuk tanya jawab.
          Bulan ini asisten otomatis memakai {home.quota.autoSpent} dari batas {home.quota.monthlyCap}.
        </p>
      )}
      {items.length === 0 ? (
        <Panel>
          <StateView kind="receipt" title="Belum ada pesan" size="sm" action={settingsLink}>
            {home?.enabled
              ? 'Ringkasan dan peringatan pertama datang besok pagi.'
              : owner
                ? 'Asisten otomatis belum menyala. Nyalakan agar asisten merangkum jualan setiap pagi.'
                : 'Belum ada peringatan untuk Anda.'}
          </StateView>
        </Panel>
      ) : (
        <Panel className="flex flex-col">
          <ul className="flex flex-col divide-y divide-default-primary">
            {items.map((m) => (
              <li key={m.id}>
                <MessageItem m={m} home={home} owner={owner} />
              </li>
            ))}
          </ul>
          <ListPager
            page={page}
            perPage={perPage}
            total={total}
            shown={items.length}
            noun="pesan"
            onPage={(n) => void go({ search: (s) => ({ ...s, page: n > 1 ? n : undefined }) })}
            onPerPage={(n) => void go({ search: (s) => ({ ...s, perPage: n, page: undefined }) })}
          />
        </Panel>
      )}
    </Page>
  )
}

const dayText = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`)
  return Number.isNaN(d.getTime())
    ? day
    : d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function MessageItem({ m: first, home, owner }: { m: Message; home: Home | null; owner: boolean }) {
  const [m, setM] = useState(first)
  const [open, setOpen] = useState(first.isNew)
  const [busy, setBusy] = useState(false)
  const me = root.useLoaderData() as { actor?: { name: string | null } } | null
  const name = me?.actor?.name ?? null
  const cost = costText(m)

  const retry = async () => {
    setBusy(true)
    const r = await retryAutoMessage({ data: { id: m.id } }).catch(() => null)
    setBusy(false)
    if (r?.ok && r.data) {
      setM(r.data)
      if (r.data.status === 'ready') return notifySuccess(`${KIND_TITLE[m.kind]} sudah dibuat`)
    }
    showError(r && !r.ok ? { status: r.status, error: r.error } : null, {
      action: 'membuat pesan asisten',
      title: `${KIND_TITLE[m.kind]} belum bisa dibuat`,
      fallback: 'Asisten belum bisa dihubungi. Kredit tidak terpakai. Coba lagi nanti.',
    })
  }

  return (
    <article className="flex flex-col gap-2 p-4">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-start justify-between gap-3 text-left"
      >
        <span className="flex flex-col">
          <span className="font-semibold text-default-primary">{m.status === 'ready' ? KIND_TITLE[m.kind] : stateTitle(m)}</span>
          <span className="text-xs text-default-secondary">
            {dayText(m.day)}
            {cost ? ` | ${cost}` : ''}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {m.isNew && <Badge color="primary">Baru</Badge>}
          {m.status === 'failed' && <Badge color="danger">Gagal</Badge>}
          {m.status === 'paused' && <Badge color="warning">Dijeda</Badge>}
        </span>
      </button>
      {!open ? (
        <p className="line-clamp-2 text-sm text-default-secondary">{m.status === 'ready' ? messageText(m) : stateText(m, home)}</p>
      ) : m.status !== 'ready' ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-default-secondary">{stateText(m, home)}</p>
          {m.kind === 'alerts' && <AlertList m={m} />}
          {m.status === 'failed' && owner && (
            <div>
              <Button type="outline" width="auto" isLoading={busy} disabled={busy} onClick={() => void retry()}>
                Coba lagi
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {m.body && <p className="text-sm leading-6 text-default-primary">{m.body}</p>}
          {m.kind === 'summary' && m.week.length > 0 && <WeekBars week={m.week} />}
          {m.kind === 'alerts' && <AlertList m={m} />}
          {m.kind === 'promo' && m.draft && <DraftCard draft={m.draft} as={recordedAs(name, owner)} />}
          {m.kind === 'promo' && !m.draft && (
            <p className="text-sm text-default-secondary">Belum ada produk yang cocok untuk dipromosikan minggu ini.</p>
          )}
          {m.kind === 'summary' && (
            <div>
              <Button asChild type="outline" width="auto">
                <Link to="/asisten">Tanya lebih lanjut</Link>
              </Button>
            </div>
          )}
        </div>
      )}
    </article>
  )
}

function AlertList({ m }: { m: Message }) {
  return (
    <ul className="flex flex-col gap-2">
      {m.alerts.map((a) => {
        const l = ALERT_LINKS[a.kind]
        return (
          <li key={a.kind} className="rounded-[12px] border border-default-primary p-3">
            <p className="text-sm font-medium text-default-primary">{alertLine(a)}</p>
            {a.kind === 'stock_low' && a.rows.length > 0 && (
              <dl className="mt-1 flex flex-col">
                {a.rows.map((r) => (
                  <div key={r.name} className="flex justify-between gap-3 text-sm">
                    <dt className="text-default-secondary [overflow-wrap:anywhere]">{r.name}</dt>
                    <dd className="whitespace-nowrap font-medium text-default-primary">{r.out ? 'Habis' : `${r.onHand} ${r.unit}`}</dd>
                  </div>
                ))}
              </dl>
            )}
            {a.kind === 'unsold_30' && a.names.length > 0 && (
              <p className="mt-1 text-sm text-default-secondary">{a.names.join(', ')}</p>
            )}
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
      <li className="text-xs text-default-secondary">
        Asisten hanya menerima jumlah, nama produk dan hitungan, tidak pernah nama, nomor atau catatan pelanggan.
      </li>
    </ul>
  )
}

/** Design 81 screen 3: the week's net sales as bars, yesterday first. */
function WeekBars({ week }: { week: { day: string; sales: number }[] }) {
  const bars = weekBars(week)
  const rows = week.map((d, i) => ({ ...d, label: weekLabel(d.day, i, week.length), width: bars[i] })).reverse()
  return (
    <figure className="rounded-[12px] border border-default-primary p-3">
      <figcaption className="pb-2 text-xs font-semibold uppercase tracking-wide text-default-secondary">Hasil jualan 7 hari</figcaption>
      <ul className="flex flex-col gap-1.5">
        {rows.map((r, i) => (
          <li key={r.day} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2 text-sm">
            <span className="truncate text-default-secondary">{r.label}</span>
            <span className="h-2.5 overflow-hidden rounded-full bg-default-secondary" aria-hidden>
              <span
                className={`block h-full rounded-full ${i === 0 ? 'bg-default-brand' : 'bg-default-brand opacity-60'}`}
                style={{ width: `${r.width}%` }}
              />
            </span>
            <b className="whitespace-nowrap font-semibold tabular-nums text-default-primary">{rupiah(r.sales)}</b>
          </li>
        ))}
      </ul>
    </figure>
  )
}
