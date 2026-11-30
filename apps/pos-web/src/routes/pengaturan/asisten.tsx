import { Button, Skeleton } from '@umkmall/ui/primitives'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { Power, PowerOff } from 'lucide-react'
import { useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { Empty, Page, Panel } from '@/components/page'
import { notifySuccess, showError } from '@/lib/feedback'
import { loadAgentStatus, setAgentAccess, type AgentStatus } from './-asisten-api'
import { AGENT_CAN, lastText, todayText } from './-asisten'

// "Asisten UMKMall" (UMK-2171, design 64): whether UMKMall's agent may act in this store, what it did today, and the
// owner's switch. Turning it off ends every agent session at once; every action it takes is in "Log aktivitas".
export const Route = createFileRoute('/pengaturan/asisten')({
  loader: () => loadAgentStatus().catch((): AgentStatus => ({ ok: false, status: 0 })),
  pendingComponent: AgentLoading,
  component: AgentScreen,
})

const crumbs = [{ label: 'Pengaturan', to: '/pengaturan' }, { label: 'Asisten UMKMall' }]

function AgentLoading() {
  return (
    <Page title="Asisten UMKMall" crumbs={crumbs}>
      <Panel className="flex flex-col gap-4 p-4 md:p-6">
        <div role="status" aria-label="Memuat" className="flex flex-col gap-3">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-4 w-full max-w-lg" />
          <Skeleton className="h-4 w-56" />
          <Skeleton className="h-11 w-full sm:w-64" />
        </div>
      </Panel>
    </Page>
  )
}

function AgentScreen() {
  const status = Route.useLoaderData()
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  if (!status.ok)
    return (
      <Page title="Asisten UMKMall" crumbs={crumbs}>
        <Panel>
          {status.status === 403 ? (
            <Empty title="Hanya pemilik toko yang bisa mengatur asisten" />
          ) : (
            <Empty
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

  const { enabled, today } = status

  async function toggle(next: boolean) {
    if (busy) return
    setBusy(true)
    const res = await setAgentAccess({ data: { enabled: next } }).catch(() => ({ ok: false, status: 0 }))
    setBusy(false)
    if (!res.ok) {
      showError(res, {
        action: next ? 'menyalakan asisten' : 'mematikan asisten',
        title: next ? 'Asisten belum bisa dinyalakan' : 'Asisten belum bisa dimatikan',
        fallback: next ? 'Asisten tetap mati sampai berhasil.' : 'Asisten tetap menyala sampai berhasil.',
        retry: () => void toggle(next),
      })
      return
    }
    notifySuccess(next ? 'Asisten dinyalakan' : 'Asisten dimatikan')
    await router.invalidate()
  }

  return (
    <Page title="Asisten UMKMall" crumbs={crumbs}>
      <Panel className="flex flex-col gap-4 p-4 md:p-6">
        <p className="flex items-center gap-2 text-lg font-semibold text-default-primary">
          {enabled ? (
            <Power className="size-5 text-default-success" aria-hidden />
          ) : (
            <PowerOff className="size-5 text-default-secondary" aria-hidden />
          )}
          {enabled ? 'Asisten menyala' : 'Asisten mati'}
        </p>
        <p className="max-w-prose text-default-secondary">
          {enabled ? AGENT_CAN : 'Asisten tidak bisa mencatat apa pun di toko ini sampai Anda menyalakannya lagi.'}
        </p>
        {today ? (
          <div className="flex flex-col gap-1 text-sm">
            <p className="font-medium text-default-primary">{todayText(today.count)}</p>
            {today.last && <p className="text-default-secondary">{lastText(today.last, today.timezone)}</p>}
          </div>
        ) : (
          <p className="text-sm text-default-secondary">Aksi hari ini belum bisa dimuat. Lihat di Log aktivitas.</p>
        )}
        <ActionRow>
          <Button asChild type="outline" color="light" width="auto">
            <Link to="/pengaturan/log-aktivitas" search={{ group: 'agent', period: '1' }}>
              Lihat aksinya
            </Link>
          </Button>
          {enabled ? (
            <Button color="danger" width="auto" isLoading={busy} onClick={() => void toggle(false)}>
              Matikan asisten
            </Button>
          ) : (
            <Button width="auto" isLoading={busy} onClick={() => void toggle(true)}>
              Nyalakan asisten
            </Button>
          )}
        </ActionRow>
      </Panel>
    </Page>
  )
}
