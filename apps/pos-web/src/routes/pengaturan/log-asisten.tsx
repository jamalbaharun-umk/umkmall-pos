import { Alert, Skeleton } from '@lapak/ui/primitives'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { ListPager } from '@/components/list-pager'
import { Page, Panel } from '@/components/page'
import { Empty } from '@/components/pos-page'
import { PER_PAGE, pageOf, perPageOf, type PageSearch } from '@/lib/paging'
import { loadOutbound, type Failure } from './-koneksi-api'
import { personaLabel } from './-koneksi'

// Log asisten (A6, design 82 v8 screen 5d): every action a person approved that left the POS through an assistant.
// Who, what, where to and when; never the message, the file or a phone number. Read only; the owner's.
export const Route = createFileRoute('/pengaturan/log-asisten')({
  validateSearch: (s: Record<string, unknown>): PageSearch => ({ page: pageOf(s.page), perPage: perPageOf(s.perPage) }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) =>
    loadOutbound({ data: { page: deps.page ?? 1, perPage: deps.perPage ?? PER_PAGE } }).catch(
      (): Failure => ({ ok: false, status: 0, message: '' }),
    ),
  pendingComponent: LogLoading,
  component: LogScreen,
})

const crumbs = [{ label: 'Pengaturan', to: '/pengaturan' }, { label: 'Log asisten' }]

function LogLoading() {
  return (
    <Page title="Log asisten" crumbs={crumbs}>
      <Panel>
        <div role="status" aria-label="Memuat" className="flex flex-col gap-3 p-4">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      </Panel>
    </Page>
  )
}

const when = (iso: string) =>
  new Date(iso).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  })

function LogScreen() {
  const r = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: '/pengaturan/log-asisten' })
  if (!r.ok) {
    return (
      <Page title="Log asisten" crumbs={crumbs}>
        <Alert variant="danger">
          {r.status === 403 ? 'Log asisten hanya untuk pemilik toko.' : r.message || 'Log asisten belum bisa dimuat. Coba lagi.'}
        </Alert>
      </Page>
    )
  }
  const page = search.page ?? 1
  const perPage = search.perPage ?? PER_PAGE
  return (
    <Page title="Log asisten" crumbs={crumbs}>
      <Panel>
        {r.rows.length === 0 ? (
          <Empty kind="receipt" title="Belum ada tindakan asisten" hint="Email, file, posting, dan pesan WhatsApp yang Anda setujui akan tercatat di sini." />
        ) : (
          <ul className="flex flex-col divide-y divide-default-primary">
            {r.rows.map((row) => (
              <li key={row.id} className="flex flex-col gap-1 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-col">
                  <strong className="text-default-primary">{row.action}</strong>
                  <span className="text-sm text-default-secondary [overflow-wrap:anywhere]">Ke: {row.target || 'Tanpa tujuan'}</span>
                </div>
                <div className="flex flex-col text-sm text-default-secondary sm:items-end">
                  <span>
                    {personaLabel(row.persona)} · disetujui {row.actorKind === 'owner' ? 'pemilik' : 'staf'}
                  </span>
                  <span>{when(row.createdAt)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <ListPager
          page={page}
          perPage={perPage}
          total={r.total}
          shown={r.rows.length}
          noun="tindakan"
          onPage={(p) => void navigate({ search: { ...search, page: p } })}
          onPerPage={(n) => void navigate({ search: { page: undefined, perPage: n } })}
        />
      </Panel>
    </Page>
  )
}
