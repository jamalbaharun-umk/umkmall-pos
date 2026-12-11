import { Alert, Button } from '@lapak/ui/primitives'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { useEffect, useRef, type ReactNode } from 'react'
import { ActionRow } from '@/components/action-row'
import { notifySuccess } from '@/lib/feedback'
import { Empty, Page, PageError, PageLoading, Panel } from '@/components/page'
import { api } from '@/lib/api.server'
import { getSessionToken, takeClerkSignOut } from '@/lib/session.server'
import { clerkPublishableKey } from '@/lib/clerk'
import { devSignInUser } from '@/lib/sign-in'
import { OwnerSignIn } from './-owner-sign-in'
import { HomeShortcuts, useCan } from '@/components/shell'
import { DashboardWidgets } from './-dashboard'
import { QueuedSalesBadge } from './kasir/-sale-outbox-panel'
import { AutoHomeCards } from './asisten/-auto-cards'

const getHome = createServerFn().handler(async () => {
  const devSignIn = Boolean(devSignInUser())
  // Signed out: the sign-in card. Google through Clerk (plan 2026-12-11-009).
  if (!getSessionToken())
    return {
      signedIn: false as const,
      devSignIn,
      clerkKey: clerkPublishableKey() ?? null,
      clerkSignOut: takeClerkSignOut(),
    }
  const res = await api('/catalog/products?perPage=1')
  if (!res.ok) throw new Error('Gagal memuat toko')
  const { total } = (await res.json()) as { total: number }
  // UMK-2128: template products waiting for a price; an actor without catalog.manage is refused and sees none.
  const waiting = await api('/onboarding/unpriced')
  const unpriced = waiting.ok ? ((await waiting.json()) as { total: number }).total : 0
  return { signedIn: true as const, products: total, unpriced, devSignIn }
})

export const Route = createFileRoute('/')({
  validateSearch: (search): { gagal?: number; masuk?: 1; keluar?: 1 } => ({
    ...(search.gagal === undefined
      ? {}
      : { gagal: Number.isInteger(Number(search.gagal)) ? Number(search.gagal) : 1 }),
    ...(search.masuk ? { masuk: 1 as const } : {}),
    ...(search.keluar ? { keluar: 1 as const } : {}),
  }),
  loader: () => getHome(),
  component: Home,
  pendingComponent: PageLoading,
  errorComponent: PageError,
})

function Home() {
  const home = Route.useLoaderData()
  const { gagal, masuk, keluar } = Route.useSearch()
  const navigate = useNavigate({ from: '/' })
  // Design 40 (owner ruling 2026-11-30): the owner's PIN is asked the first time it is needed (a void, a discount
  // approval, "Serahkan ke pembantu"), never right after signing in.
  // Sign-in and sign-out are full-page POSTs; they land here with a one-shot flag for the toast.
  // UMK-2154: once per landing. The effect runs twice for one flag (React's double effect run in development, and
  // again when the flag is stripped below), so the ref remembers that this page already said it.
  const toasted = useRef(false)
  useEffect(() => {
    if ((!masuk && !keluar) || toasted.current) return
    toasted.current = true
    // Next tick: the Toaster renders after the page, so it subscribes after this effect runs.
    // Not cleared on re-run: stripping the flag below re-runs this effect before the timer fires.
    setTimeout(() => notifySuccess(masuk ? 'Berhasil masuk' : 'Anda sudah keluar'))
    void navigate({ search: ({ masuk: _m, keluar: _k, ...rest }) => rest, replace: true })
  }, [masuk, keluar, navigate])
  return home.signedIn ? (
    <Dashboard products={home.products} unpriced={home.unpriced} />
  ) : (
    <OwnerSignIn failed={gagal} devSignIn={home.devSignIn} clerkKey={home.clerkKey} clerkSignOut={home.clerkSignOut} />
  )
}

/**
 * The dashboard. With `reports.view` it is the chart widgets (design feature 35, UMK-1972); the quick start below stays
 * for a signed-in actor without that permission (no card shows) and for a store with no product yet.
 */
function Dashboard({ products, unpriced }: { products: number; unpriced: number }) {
  const canReport = useCan('reports.view')
  return (
    <Page title="Dasbor">
      <QueuedSalesBadge />
      {unpriced > 0 && (
        <Alert variant="warning" size="small">
          {unpriced} produk belum punya harga dan belum tampil di kasir.{' '}
          <Link to="/mulai/harga" className="font-semibold underline">
            Isi harga
          </Link>
        </Alert>
      )}
      {/* Design 81: Asisten otomatis, for every signed-in person (each sees what their role allows). */}
      {products > 0 && <AutoHomeCards />}
      {/* A store without products starts here first (UMK-2128); the charts would be empty anyway. */}
      {/* Design 80: without the report widgets (a cashier) the shortcuts lead the page; with them they sit under the hero. */}
      {!canReport && <HomeShortcuts />}
      {products === 0 && <QuickStartPanel products={products} />}
      {canReport && <DashboardWidgets />}
      {!canReport && products > 0 && <QuickStartPanel products={products} />}
    </Page>
  )
}

function QuickStartPanel({ products }: { products: number }) {
  const canEdit = useCan('catalog.manage')
  return (
    <>
      <Panel>
        {products === 0 ? (
          <Empty kind="box"
            title="Belum ada produk"
            action={
              canEdit && (
                <Button asChild type="primary" color="primary" size="small" width="auto">
                  <Link to="/mulai">Mulai siapkan toko</Link>
                </Button>
              )
            }
          >
            {canEdit
              ? 'Pilih template usaha, pindahkan data dari Excel, atau mulai dari resep.'
              : 'Pemilik toko belum menambahkan produk.'}
          </Empty>
        ) : (
          <QuickStart>
            <Button asChild type="outline" color="primary" size="small" width="auto">
              <Link to="/catalog/products">Produk ({products})</Link>
            </Button>
            <Button asChild type="primary" color="primary" size="small" width="auto">
              <a href="/kasir">Buka kasir</a>
            </Button>
          </QuickStart>
        )}
      </Panel>
    </>
  )
}

function QuickStart({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 p-6 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="font-semibold text-default-primary">Siap berjualan</p>
        <p className="text-sm text-default-secondary">Buka kasir untuk mencatat penjualan hari ini.</p>
      </div>
      <ActionRow className="sm:w-auto">{children}</ActionRow>
    </div>
  )
}
