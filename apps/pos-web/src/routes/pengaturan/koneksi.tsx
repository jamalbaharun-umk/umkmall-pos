import { Alert, Badge, Button, Skeleton } from '@lapak/ui/primitives'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { useConfirm } from '@/components/confirm'
import { Page, Panel } from '@/components/page'
import { Empty } from '@/components/pos-page'
import { useIsOwner } from '@/components/shell'
import { notifySuccess, showError } from '@/lib/feedback'
import { checkConnection, endConnection, loadConnections, startConnection, type Failure } from './-koneksi-api'
import { actionOf, STATE_TEXT, STATE_TONE, usedByText, type Connection } from './-koneksi'

// Koneksi asisten (A6, design 82 v8 screen 3d): the outside services the preset assistants may use. The owner signs in
// on the provider's own page (Google, Meta, Canva, through Composio); POS keeps no password or token. Putuskan revokes
// the access at the provider; what was already sent stays where it went. Every change is in Log aktivitas.
export const Route = createFileRoute('/pengaturan/koneksi')({
  loader: () => loadConnections().catch((): Failure => ({ ok: false, status: 0, message: '' })),
  pendingComponent: KoneksiLoading,
  component: KoneksiScreen,
})

const crumbs = [{ label: 'Pengaturan', to: '/pengaturan' }, { label: 'Koneksi asisten' }]
const CALLBACK_PATH = '/pengaturan/koneksi'

function KoneksiLoading() {
  return (
    <Page title="Koneksi asisten" crumbs={crumbs}>
      <Panel className="flex flex-col gap-3 p-4 md:p-6">
        <div role="status" aria-label="Memuat" className="flex flex-col gap-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      </Panel>
    </Page>
  )
}

function KoneksiScreen() {
  const first = Route.useLoaderData()
  const isOwner = useIsOwner()
  const confirm = useConfirm()
  const [list, setList] = useState<Connection[]>(first.ok ? first.connections : [])
  const [busy, setBusy] = useState<string | null>(null)
  const checked = useRef(false)

  const setState = (id: string, state: Connection['state']) =>
    setList((l) => l.map((c) => (c.id === id ? { ...c, state } : c)))

  const check = async (c: Connection, quiet = false) => {
    setBusy(c.id)
    const r = await checkConnection({ data: { id: c.id } }).catch((): Failure => ({ ok: false, status: 0, message: '' }))
    setBusy(null)
    if (!r.ok) {
      if (!quiet)
        showError({ status: r.status, error: r.message }, { action: 'mengecek koneksi', title: `${c.name} belum bisa dicek`, fallback: r.message })
      return
    }
    setState(c.id, r.state)
    if (r.state === 'connected') notifySuccess(`${c.name} terhubung`)
  }

  // Back from the provider's page: read again every connection that was waiting for the sign-in.
  useEffect(() => {
    if (checked.current) return
    checked.current = true
    for (const c of list) if (c.state === 'pending') void check(c, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!isOwner) {
    return (
      <Page title="Koneksi asisten" crumbs={crumbs}>
        <Panel>
          <Empty kind="lock" title="Hanya pemilik" hint="Koneksi asisten diatur oleh pemilik toko." />
        </Panel>
      </Page>
    )
  }
  if (!first.ok) {
    return (
      <Page title="Koneksi asisten" crumbs={crumbs}>
        <Alert variant="danger">{first.message || 'Koneksi belum bisa dimuat. Coba lagi.'}</Alert>
      </Page>
    )
  }

  const connect = async (c: Connection) => {
    setBusy(c.id)
    const r = await startConnection({
      data: { id: c.id, callbackUrl: `${window.location.origin}${CALLBACK_PATH}` },
    }).catch((): Failure => ({ ok: false, status: 0, message: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }))
    if (!r.ok) {
      setBusy(null)
      showError({ status: r.status, error: r.message }, { action: 'menghubungkan', title: `${c.name} belum terhubung`, fallback: r.message })
      return
    }
    window.location.assign(r.url)
  }

  const disconnect = (c: Connection) =>
    confirm.ask(
      `Putuskan ${c.name}?`,
      async () => {
        const r = await endConnection({ data: { id: c.id } })
        if (!r.ok) return { status: r.status, error: r.message }
        setState(c.id, 'not_connected')
        notifySuccess(`${c.name} diputus`)
      },
      {
        label: 'Putuskan',
        action: `memutus ${c.name}`,
        body: 'Asisten tidak bisa memakai layanan ini lagi dan akses POS di penyedia dicabut. Yang sudah terkirim tetap ada di sana.',
      },
    )

  const anyConnected = list.some((c) => c.state === 'connected' || c.state === 'needs_reauth' || c.state === 'pending')
  return (
    <Page title="Koneksi asisten" crumbs={crumbs}>
      <Panel className="flex flex-col gap-4 p-4 md:p-6">
        <p className="max-w-2xl text-sm text-default-secondary">
          Asisten hanya menyiapkan. Email jadi draf, posting dan file menunggu Anda menekan tombol di kartunya. Anda masuk di
          halaman penyedia sendiri; POS tidak menyimpan kata sandi.
        </p>
        {!anyConnected && (
          <p className="text-sm text-default-secondary">Belum ada layanan yang terhubung. WhatsApp sudah siap lewat tautan.</p>
        )}
        <ul className="flex flex-col divide-y divide-default-primary rounded-[12px] border border-default-primary">
          {list.map((c) => {
            const act = actionOf(c.state)
            return (
              <li key={c.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-default-primary">{c.name}</strong>
                    <Badge color={STATE_TONE[c.state] === 'success' ? 'success' : STATE_TONE[c.state] === 'warning' ? 'warning' : 'light'}>
                      {STATE_TEXT[c.state]}
                    </Badge>
                  </div>
                  <span className="text-sm text-default-secondary">{c.use}</span>
                  <span className="text-xs text-default-secondary">{usedByText(c.usedBy)}</span>
                  {c.state === 'needs_reauth' && (
                    <span className="text-sm text-default-primary">Masuk Anda di {c.name} sudah berakhir. Sambungkan ulang.</span>
                  )}
                  {c.state === 'unavailable' && (
                    <span className="text-xs text-default-secondary">Belum disiapkan UMKMall untuk toko ini.</span>
                  )}
                </div>
                {act && (
                  <div className="sm:shrink-0">
                    {act === 'connect' && (
                      <Button width="auto" isLoading={busy === c.id} disabled={busy !== null} onClick={() => void connect(c)}>
                        Hubungkan
                      </Button>
                    )}
                    {act === 'reconnect' && (
                      <Button width="auto" isLoading={busy === c.id} disabled={busy !== null} onClick={() => void connect(c)}>
                        Sambungkan ulang
                      </Button>
                    )}
                    {act === 'check' && (
                      <Button type="outline" width="auto" isLoading={busy === c.id} disabled={busy !== null} onClick={() => void check(c)}>
                        Cek lagi
                      </Button>
                    )}
                    {act === 'disconnect' && (
                      <Button type="outline" color="danger" width="auto" disabled={busy !== null} onClick={() => disconnect(c)}>
                        Putuskan
                      </Button>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        <p className="text-sm text-default-secondary">
          Yang dikerjakan asisten lewat layanan ini ada di{' '}
          <Link to="/pengaturan/log-asisten" className="font-semibold text-default-brand underline-offset-2 hover:underline">
            Log asisten
          </Link>
          .
        </p>
      </Panel>
      {confirm.dialog}
    </Page>
  )
}
