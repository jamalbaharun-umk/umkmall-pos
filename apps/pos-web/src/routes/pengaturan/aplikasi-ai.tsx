import { Alert, Badge, Button, Skeleton } from '@lapak/ui/primitives'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { useConfirm } from '@/components/confirm'
import { useLocalPager } from '@/components/list-pager'
import { Page, Panel } from '@/components/page'
import { Empty } from '@/components/pos-page'
import { useIsOwner } from '@/components/shell'
import { notifySuccess } from '@/lib/feedback'
import { loadApps, revokeApp, type AppGrant, type AppsState } from './-aplikasi-ai-api'
import { setupGuides, usedText } from './-aplikasi-ai'

// Plan 2026-12-13-001: AI apps (Claude, Codex, Hermes...) reach the store through MCP once the owner approved them on
// the consent page. Here the owner sees which apps hold access, how to add one, and cuts one off with Putuskan.
export const Route = createFileRoute('/pengaturan/aplikasi-ai')({
  loader: () => loadApps().catch((): AppsState => ({ ok: false, status: 0 })),
  pendingComponent: AppsLoading,
  component: AppsScreen,
})

const TITLE = 'Aplikasi AI'
const crumbs = [{ label: 'Pengaturan', to: '/pengaturan' }, { label: TITLE }]

const when = (iso: string) =>
  new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso))

function AppsLoading() {
  return (
    <Page title={TITLE} crumbs={crumbs}>
      <Panel className="p-4 md:p-6">
        <div role="status" aria-label="Memuat" className="flex flex-col gap-3">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      </Panel>
    </Page>
  )
}

function AppsScreen() {
  const state = Route.useLoaderData()
  const isOwner = useIsOwner()
  const router = useRouter()
  const confirm = useConfirm()
  const [gone, setGone] = useState<string[]>([])
  const apps = state.ok ? state.data.filter((a) => !gone.includes(a.id)) : []
  const { shown, pager } = useLocalPager(apps, 'aplikasi')

  if (!isOwner)
    return (
      <Page title={TITLE} crumbs={crumbs}>
        <Panel>
          <Empty kind="lock" title="Hanya pemilik" hint="Aplikasi AI dihubungkan dan diputus oleh pemilik toko." />
        </Panel>
      </Page>
    )
  if (!state.ok)
    return (
      <Page title={TITLE} crumbs={crumbs}>
        <Alert variant="danger">
          Daftar aplikasi belum bisa dimuat.{' '}
          <button type="button" className="font-semibold underline" onClick={() => void router.invalidate()}>
            Coba lagi
          </button>
        </Alert>
      </Page>
    )

  const cut = (a: AppGrant) =>
    confirm.ask(
      `Putuskan ${a.clientName}?`,
      async () => {
        const r = await revokeApp({ data: { id: a.id } })
        if (!r.ok && r.status !== 404) return { status: r.status }
        setGone((g) => [...g, a.id])
        notifySuccess(`${a.clientName} diputus`)
      },
      {
        label: 'Putuskan',
        action: `memutus ${a.clientName}`,
        body: 'Aplikasi ini langsung tidak bisa membaca atau mencatat apa pun di toko Anda. Untuk memakainya lagi, hubungkan ulang dari aplikasinya.',
      },
    )

  return (
    <Page title={TITLE} crumbs={crumbs}>
      <Panel className="flex flex-col gap-4 p-4 md:p-6">
        <h2 className="text-lg font-bold text-default-primary">Aplikasi yang terhubung</h2>
        {apps.length === 0 ? (
          <Empty kind="people" title="Belum ada aplikasi AI" hint="Hubungkan Claude, Codex atau Hermes dengan cara di bawah." />
        ) : (
          <>
            <ul className="flex flex-col divide-y divide-default-primary rounded-[12px] border border-default-primary">
              {shown.map((a) => (
                <li key={a.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="break-words text-default-primary">{a.clientName}</strong>
                      <Badge color={a.write ? 'warning' : 'light'}>{a.write ? 'Membaca dan mencatat' : 'Membaca saja'}</Badge>
                    </div>
                    <span className="break-all text-sm text-default-secondary">{a.clientHost}</span>
                    <span className="text-xs text-default-secondary">
                      Dihubungkan {when(a.createdAt)}. Terakhir dipakai: {usedText(a.lastUsedAt, when)}.
                    </span>
                  </div>
                  <div className="sm:shrink-0">
                    <Button type="outline" color="danger" width="auto" onClick={() => cut(a)}>
                      Putuskan
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            {pager}
          </>
        )}
        <p className="text-sm text-default-secondary">
          Semua yang dilakukan aplikasi ini tercatat di{' '}
          <Link to="/pengaturan/log-aktivitas" className="font-semibold text-default-brand underline-offset-2 hover:underline">
            Log aktivitas
          </Link>
          .
        </p>
      </Panel>
      <Panel className="flex flex-col gap-4 p-4 md:p-6">
        <h2 className="text-lg font-bold text-default-primary">Hubungkan aplikasi baru</h2>
        {state.mcpUrl ? (
          <>
            <p className="max-w-2xl text-sm text-default-secondary">
              Tambahkan Tokolio di aplikasi AI Anda. Aplikasi akan membuka halaman izin Tokolio: masuk dengan Google, periksa
              nama aplikasinya, lalu tekan Izinkan. Tidak perlu menyalin kunci atau kata sandi.
            </p>
            <div className="flex flex-col gap-4">
              {setupGuides(state.mcpUrl).map((g) => (
                <section key={g.app} className="flex flex-col gap-1">
                  <h3 className="font-semibold text-default-primary">{g.app}</h3>
                  <p className="text-sm text-default-secondary">{g.how}</p>
                  <pre className="overflow-x-auto rounded-[12px] border border-default-primary bg-default-secondary p-3 text-sm text-default-primary">
                    <code>{g.code}</code>
                  </pre>
                </section>
              ))}
            </div>
          </>
        ) : (
          <Alert variant="info">Menghubungkan aplikasi AI belum diatur di lingkungan ini.</Alert>
        )}
      </Panel>
      {confirm.dialog}
    </Page>
  )
}
