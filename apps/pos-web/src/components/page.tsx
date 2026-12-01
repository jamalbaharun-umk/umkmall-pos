import { Button, Icon, Skeleton } from '@umkmall/ui/primitives'
import { Card } from '@umkmall/ui/compositions'
import { Link, useRouter, useRouterState, type ErrorComponentProps } from '@tanstack/react-router'
import { Inbox } from 'lucide-react'
import type { ReactNode } from 'react'
import { actionRowClass } from '@/lib/action-row'
import { isNotFoundError, parentPath } from '@/lib/not-found'
import { looksOffline } from '@/lib/offline-error'
import { GuideButton } from './guide'
import { OfflineNotice } from './offline-notice'
import { useCan } from './shell'

export type Crumb = { label: string; to?: string; params?: Record<string, string> }

/**
 * One screen inside the shell, laid out like a Lakasir (Filament) page: breadcrumbs, a bold title with the page
 * actions on its right, then the content.
 */
export function Page({
  title,
  crumbs = [],
  actions,
  children,
}: {
  title: ReactNode
  crumbs?: Crumb[]
  actions?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <header className="flex flex-col gap-2">
        {crumbs.length > 0 && (
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-sm text-default-secondary">
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-1">
                {i > 0 && <Icon name="chevron-right" className="size-4" aria-hidden />}
                {c.to ? (
                  <Link to={c.to} params={c.params} className="inline-flex min-h-11 items-center hover:text-default-primary">
                    {c.label}
                  </Link>
                ) : (
                  <span>{c.label}</span>
                )}
              </span>
            ))}
          </nav>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* R10: title and "? Panduan" stay on one line (the title wraps, the button never drops under it). */}
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="min-w-0 text-2xl font-bold text-default-primary md:text-3xl" data-guide="page-title">
              {title}
            </h1>
            <GuideButton />
          </div>
          {/* F7-03: four actions on a tablet wrap onto a second row instead of running off the screen. */}
          {actions && <div className={actionRowClass({ className: 'sm:w-auto sm:flex-wrap' })}>{actions}</div>}
        </div>
      </header>
      {children}
    </div>
  )
}

/** The white rounded panel Lakasir puts tables and forms on. */
export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    // No overflow-hidden: it clipped the in-place Select lists (a portalled list can't be used, see POS-COPY.md).
    <Card variant="outlined" padding="none" className={`bg-default-primary ${className}`} data-guide="panel">
      {children}
    </Card>
  )
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-default-secondary text-default-secondary">
        <Inbox className="size-6" aria-hidden />
      </span>
      <p className="font-semibold text-default-primary">{title}</p>
      {children && <div className="max-w-md text-sm text-default-secondary">{children}</div>}
      {action && <div className={actionRowClass({ className: 'sm:w-auto sm:justify-center' })}>{action}</div>}
    </div>
  )
}

/** Loading state shared by every screen: a page-shaped skeleton. */
export function PageLoading() {
  return (
    <div role="status" aria-label="Memuat" className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-9 w-64" />
      <Skeleton className="h-64 w-full" />
    </div>
  )
}

export const NO_PERMISSION = 'Anda tidak punya izin untuk ini'

export function PageError({ error }: ErrorComponentProps) {
  const router = useRouter()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  // r8-02: no signal is not a fault of the page.
  if (looksOffline(error)) return <OfflineNotice />
  // A 403 does not get better by retrying: say so, without the retry button.
  if (error instanceof Error && error.message.startsWith(NO_PERMISSION))
    return (
      <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-8 md:py-8">
        <Forbidden />
      </div>
    )
  // A 404 does not get better by retrying either: offer the way back instead.
  if (isNotFoundError(error))
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-16 text-center">
        <p className="text-lg font-semibold text-default-primary">Data tidak ditemukan</p>
        <p className="text-sm text-default-secondary">Datanya tidak ada atau sudah dihapus.</p>
        <div className={actionRowClass({ className: 'sm:justify-center' })}>
          <Button asChild type="outline" color="primary" size="medium" width="auto">
            <Link to={parentPath(pathname)}>Kembali</Link>
          </Button>
        </div>
      </div>
    )
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-16 text-center">
      <p className="text-lg font-semibold text-default-primary">Halaman belum bisa dibuka</p>
      <p className="text-sm text-default-secondary">
        {error instanceof Error && error.message ? error.message : 'Coba lagi sebentar lagi.'}
      </p>
      <Button type="outline" color="primary" size="small" width="auto" onClick={() => router.invalidate()}>
        Coba lagi
      </Button>
    </div>
  )
}

export { rupiah } from '../lib/rupiah'

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

/** A label with the required mark, for controls that take a label but no `required` prop (Select). */
export function RequiredLabel({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <span aria-hidden className="text-default-error">
        *
      </span>
    </>
  )
}

/**
 * F9-06 / L9-04: the one page every screen shows an actor who lacks its permission: same words everywhere, no
 * "Coba lagi" (asking again does not grant it), and a way back to the screen the actor does use.
 */
export function Forbidden({ permission }: { permission?: string }) {
  const sells = useCan('sales.create')
  return (
    <Panel>
      <div data-forbidden="">
      <Empty
        title={NO_PERMISSION}
        action={
          <Button asChild type="outline" color="primary" size="medium" width="auto">
            {sells ? <Link to="/kasir">Kembali ke kasir</Link> : <Link to="/">Ke dashboard</Link>}
          </Button>
        }
      >
        {permission
          ? `Minta pemilik toko menambahkan izin “${permission}” ke peran Anda.`
          : 'Minta pemilik toko menambahkan izinnya ke peran Anda.'}
      </Empty>
      </div>
    </Panel>
  )
}

/** What a screen shows an actor who lacks its permission (the API would answer 403 anyway). */
export function NoAccess({ permission }: { permission: string }) {
  return <Forbidden permission={permission} />
}
