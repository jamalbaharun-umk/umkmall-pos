import { Badge, Button, Switch } from '@lapak/ui/primitives'
import { createFileRoute, getRouteApi, Link, useNavigate, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { ListPager } from '@/components/list-pager'
import { useGuides } from '@/components/guide'
import { Page, PageLoading, Panel } from '@/components/page'
import { requireSession } from '@/lib/session-gate'
import { notifySuccess, showError } from '@/lib/feedback'
import { GUIDES } from '@/guides'
import { seenText } from './-guides'
import { FIRST_STEPS } from './-first-steps'
import { alreadyFor } from './-already'
import { PER_PAGE_OPTIONS, slicePage } from '@/lib/paging'

export const Route = createFileRoute('/pengaturan/panduan')({
  loader: () => requireSession(),
  component: GuideCenter,
})

/**
 * UMK-2134 "Panduan" (design 46, screen 5): every guide with whether this person has seen it, "Ulangi" per guide
 * (opens its screen, where it starts again), "Ulangi semua", and the "Teks besar" switch (20 px bubbles).
 */
function GuideCenter() {
  const guides = useGuides()
  const navigate = useNavigate()
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  // Only screens this person can open (the navigation hides the others).
  const visible = GUIDES.filter((g) => Boolean((router.routesByPath as unknown as Record<string, unknown>)[g.to]))

  if (!guides?.progress) return <PageLoading />
  const progress = guides.progress
  const seen = visible.filter((g) => progress.has(g.key)).length

  async function again(key: string | null, to?: string) {
    if (!guides || busy) return
    setBusy(key ?? '*')
    const ok = await guides.reset(key)
    setBusy(null)
    if (!ok) {
      showError({ code: 'GUIDE_PROGRESS_FAILED', status: 0 }, { action: 'mengulang panduan', retry: () => void again(key, to) })
      return
    }
    notifySuccess(key ? 'Panduan akan diputar lagi' : 'Semua panduan akan diputar lagi')
    if (to) void navigate({ to })
  }

  return (
    <Page title="Panduan" crumbs={[{ label: 'Pengaturan', to: '/pengaturan' }, { label: 'Panduan' }]}>
      <Panel className="flex flex-col gap-3 p-4 md:p-6">
        <p className="font-semibold text-default-primary">Mulai dari nol, 4 langkah</p>
        <ol className="flex flex-col gap-3">
          {FIRST_STEPS.map((step, i) => (
            <li key={step.to} className="flex gap-3">
              <span
                aria-hidden
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-weak-brand font-semibold text-default-brand"
              >
                {i + 1}
              </span>
              <div className="min-w-0 text-sm">
                <p className="font-semibold text-default-primary">{step.title}</p>
                <p className="text-default-secondary">{step.text}</p>
                <Link to={step.to} className="inline-flex min-h-11 items-center font-medium text-default-brand underline">
                  {step.link}
                </Link>
              </div>
            </li>
          ))}
        </ol>
      </Panel>
      <AlreadyPanel />
      <Panel className="flex flex-col gap-4 p-4 md:p-6">
        <div>
          <p className="font-semibold text-default-primary">Panduan Anda</p>
          <p className="text-default-secondary">{seenText(seen, visible.length)}</p>
        </div>
        <Switch
          label="Teks besar"
          checked={guides.largeText}
          onCheckedChange={(on) => guides.setLargeText(on)}
        />
        <ul className="flex flex-col divide-y divide-border-light">
          {visible.map((g) => (
            <li key={g.key} className="flex items-center justify-between gap-3 py-3">
              <span className="min-w-0 text-default-primary">{g.title}</span>
              <span className="flex shrink-0 items-center gap-2">
                <Badge color={progress.has(g.key) ? 'success' : 'light'}>
                  {progress.has(g.key) ? 'Sudah' : 'Belum'}
                </Badge>
                <Button
                  type="text"
                  size="small"
                  width="auto"
                  disabled={busy !== null}
                  aria-label={`Ulangi panduan ${g.title}`}
                  onClick={() => void again(g.key, g.to)}
                >
                  Ulangi
                </Button>
              </span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-default-secondary">Ketuk Ulangi untuk membuka layar itu dan memutar panduannya.</p>
        <ActionRow>
          <Button width="auto" type="outline" color="light" onClick={() => void navigate({ to: '/pengaturan' })}>
            Kembali
          </Button>
          <Button width="auto" disabled={busy !== null} onClick={() => void again(null)}>
            Ulangi semua
          </Button>
        </ActionRow>
      </Panel>
    </Page>
  )
}

const root = getRouteApi('__root__')

/** G5b (plan 2026-12-15-005): what owners keep asking for that Tokolio already does, each with a link to its screen. */
function AlreadyPanel() {
  const me = root.useLoaderData() as { actor?: { permissions?: string[] } } | null
  const permissions = me?.actor?.permissions ?? []
  const cards = alreadyFor((p) => permissions.includes(p))
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState<number>(PER_PAGE_OPTIONS[0])
  const shown = slicePage(cards, page, perPage)
  if (cards.length === 0) return null
  return (
    <Panel className="flex flex-col gap-3 p-4 md:p-6">
      <div>
        <p className="font-semibold text-default-primary">Sudah bisa di Tokolio</p>
        <p className="text-sm text-default-secondary">Yang sering ditanyakan pemilik toko, dan tempatnya.</p>
      </div>
      <ul className="flex flex-col divide-y divide-border-light">
        {shown.map((a) => (
          <li key={a.key} className="py-3 text-sm">
            <p className="font-semibold text-default-primary">{a.title}</p>
            <p className="text-default-secondary">{a.text}</p>
            <Link to={a.to} className="inline-flex min-h-11 items-center font-medium text-default-brand underline">
              {a.link}
            </Link>
          </li>
        ))}
      </ul>
      <ListPager
        page={page}
        perPage={perPage}
        total={cards.length}
        shown={shown.length}
        noun="fitur"
        onPage={setPage}
        onPerPage={(n) => {
          setPerPage(n)
          setPage(1)
        }}
      />
    </Panel>
  )
}
