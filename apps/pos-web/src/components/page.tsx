import { Button, Icon, Skeleton } from '@umkmall/ui/primitives'
import { Card } from '@umkmall/ui/compositions'
import { Link, useRouter, useRouterState, type ErrorComponentProps } from '@tanstack/react-router'
import { useEffect, type ReactNode } from 'react'
import { actionRowClass } from '@/lib/action-row'
import { isNotFoundError, parentPath } from '@/lib/not-found'
import { looksOffline } from '@/lib/offline-error'
import { isServerDown, SERVER_DOWN_RETRY_MS } from '@/lib/server-down'
import { Illustration, StateView, useTakingLong, type IllustrationKind, type IllustrationSize } from './illustration'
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

/**
 * Design 79: an empty list or panel. `kind` is the illustration of the page x state matrix (box: products and stock,
 * receipt: sales and money books, people: customers, kasbon and staff, search: a search or filter without a result).
 */
export function Empty({
  kind,
  title,
  children,
  action,
  size,
  still,
}: {
  kind: IllustrationKind
  title: string
  children?: ReactNode
  action?: ReactNode
  size?: IllustrationSize
  still?: boolean
}) {
  return (
    <StateView kind={kind} title={title} action={action} size={size} still={still}>
      {children}
    </StateView>
  )
}

/**
 * Loading state shared by every screen (design 79): the warung with hopping coins and a short line. The router shows
 * it only after 0.3 s and keeps it 0.6 s (router.tsx). After 8 s the words say the signal is slow and the data is safe.
 */
export function PageLoading() {
  const long = useTakingLong()
  return (
    <div className="il-appear mx-auto flex w-full max-w-7xl flex-col items-center gap-3 px-4 py-12 text-center md:px-8">
      <Illustration kind="shop" />
      <div role="status" className="flex flex-col items-center gap-1">
        <p className="text-lg font-semibold text-default-primary">{long ? 'Masih memuat' : 'Menyiapkan toko Anda'}</p>
        <p className="max-w-md text-sm text-default-secondary">
          {long ? 'Sinyal sedang lemah. Data Anda aman, tunggu sebentar lagi.' : 'Sebentar ya.'}
        </p>
      </div>
      <Skeleton className="mt-2 w-2/3 max-w-xs" />
      <Skeleton className="w-1/2 max-w-56" />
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
      <StateView
        kind="search"
        title="Data tidak ditemukan"
        className="mx-auto max-w-md"
        action={
          <Button asChild type="outline" color="primary" size="medium" width="auto">
            <Link to={parentPath(pathname)}>Kembali</Link>
          </Button>
        }
      >
        Datanya tidak ada atau sudah dihapus.
      </StateView>
    )
  if (isServerDown(error)) return <ServerDown onRetry={() => void router.invalidate()} />
  return (
    <StateView
      kind="error"
      title="Halaman belum bisa dibuka"
      className="mx-auto max-w-md"
      action={
        <Button type="outline" color="primary" size="small" width="auto" onClick={() => router.invalidate()}>
          Coba lagi
        </Button>
      }
    >
      {error instanceof Error && error.message ? error.message : 'Coba lagi sebentar lagi.'}
    </StateView>
  )
}

/** Design 79 "Perbaikan": the server does not answer while the device is online; the page tries again by itself. */
function ServerDown({ onRetry }: { onRetry: () => void }) {
  useEffect(() => {
    const t = setInterval(onRetry, SERVER_DOWN_RETRY_MS)
    return () => clearInterval(t)
  }, [onRetry])
  return (
    <StateView
      kind="maintenance"
      title="Server sedang diperbaiki"
      className="mx-auto max-w-md"
      live
      action={
        <Button type="outline" color="primary" size="small" width="auto" onClick={onRetry}>
          Coba lagi
        </Button>
      }
    >
      Server kasir belum menjawab. Data Anda aman. Halaman ini dicoba lagi otomatis tiap 30 detik.
    </StateView>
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
        kind="lock"
        title={NO_PERMISSION}
        action={
          <Button asChild type="outline" color="primary" size="medium" width="auto">
            {sells ? <Link to="/kasir">Kembali ke kasir</Link> : <Link to="/">Ke dasbor</Link>}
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
