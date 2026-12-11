import { PaymentOutboxFlusher } from '@/routes/piutang/-payment-outbox-panel'
import { PurchaseOutboxFlusher } from '@/routes/pembelian/-outbox-panel'
import { clearOfflineCaches } from '@/lib/scoped-store'
import { AppShell } from '@lapak/ui/layouts'
import { Alert, Button, Header, Icon, Menu, QuickActions, Sidebar, SidebarMenuItem, TabBar, TabBarItem } from '@lapak/ui/primitives'
import { Link, getRouteApi, useRouter, useRouterState } from '@tanstack/react-router'
import { forwardRef, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { NAV, activeNav, phoneTabs, shortcuts, visibleNav } from '@/nav'
import type { SoloStatus } from '@/lib/owner-pin'

export type Me = {
  tenant: { id: string; name?: string | null }
  actor: { id: string; kind: 'owner' | 'cashier' | 'helper'; name: string | null; permissions: string[] }
  /** UMK-2124: set while the owner handed the till to a helper (a `helper` session): its name and its end. */
  helper?: { name: string | null; expiresAt: string } | null
  /**
   * UMK-2121 solo-owner mode, owner sessions only (null for a cashier): `active` while the store has no staff,
   * `storeCash` while Kas toko still holds cash, `ownerPin` whether the owner made a PIN, `freshSignIn` whether the
   * session can still make the first one.
   */
  solo?: SoloStatus | null
  /** Set when UMKMall or pos-api could not be reached: the shell renders from the last known answer. */
  offline?: string | null
}

const root = getRouteApi('__root__')

// @umkmall/ui's breakpoint (md). The server renders the desktop navigation; the client switches on hydration.
const DESKTOP = '(min-width: 768px)'
function useIsDesktop(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(DESKTOP)
      media.addEventListener('change', onChange)
      return () => media.removeEventListener('change', onChange)
    },
    () => window.matchMedia(DESKTOP).matches,
    () => true,
  )
}

/** Whether the signed-in actor holds a permission (owners hold all). Hides actions the API would refuse with 403. */
export function useCan(permission: string): boolean {
  const me = root.useLoaderData() as Me | null
  return me?.actor.permissions.includes(permission) ?? false
}

/**
 * Design 80: the dashboard's round shortcuts, phone only (the sidebar is in view from `md`). Built from `SHORTCUTS` in
 * nav.ts with the navigation's own test: the route exists and the actor holds its permission.
 */
export function HomeShortcuts({ className }: { className?: string }) {
  const me = root.useLoaderData() as Me | null
  const router = useRouter()
  const exists = (to: string) => Boolean((router.routesByPath as unknown as Record<string, unknown>)[to])
  const items = shortcuts(exists, me?.actor.permissions ?? []).map((s) => ({
    to: s.to,
    label: s.label,
    icon: <s.icon className="size-5" aria-hidden />,
  }))
  return (
    <QuickActions label="Jalan pintas" items={items} linkComponent={RouterLink} className={['md:hidden', className ?? ''].join(' ')} />
  )
}

/** The signed-in actor's id (the owner's own id for a retry's approver); '' when nobody is signed in. */
export function useActorId(): string {
  const me = root.useLoaderData() as Me | null
  return me?.actor.id ?? ''
}

/** UMK-2121: whether the owner runs the store alone (no active staff); false for a cashier or when unknown. */
export function useSolo(): boolean {
  const me = root.useLoaderData() as Me | null
  return me?.solo?.active ?? false
}

/** UMK-2121: the owner's whole solo block (null for a cashier or when signed out). */
export function useSoloStatus(): SoloStatus | null {
  const me = root.useLoaderData() as Me | null
  return me?.solo ?? null
}

/** Whether the signed-in actor is the store owner (UMK-1991: only the owner marks a refund "dikembalikan manual"). */
export function useIsOwner(): boolean {
  const me = root.useLoaderData() as Me | null
  return me?.actor.kind === 'owner'
}

/** UMK-2172: whether a cashier signed in with their PIN (the till offers "Ganti kasir"). */
export function useIsCashier(): boolean {
  const me = root.useLoaderData() as Me | null
  return me?.actor.kind === 'cashier'
}

/** UMK-2124: whether this device runs the helper's sales-only till ("Mode pembantu"). */
export function useIsHelper(): boolean {
  const me = root.useLoaderData() as Me | null
  return me?.actor.kind === 'helper'
}

/** UMK-2124: the handover of a helper session (its name may be null); null for any other session. */
export function useHelper(): { name: string | null; expiresAt: string } | null {
  const me = root.useLoaderData() as Me | null
  return me?.actor.kind === 'helper' ? (me.helper ?? { name: null, expiresAt: '' }) : null
}

// SidebarMenuItem renders `linkComponent` with `href`; TanStack's Link wants `to`.
// The menu's own `active` (one entry, `activeNav`) says which row is current. The router's Link would also mark every
// entry whose path starts the address (Kasir on /kasir/riwayat), so it marks only an exact match here.
const RouterLink = forwardRef<HTMLAnchorElement, { href: string }>(({ href, ...props }, ref) => (
  <Link ref={ref} to={href} activeOptions={{ exact: true, includeSearch: false }} {...props} />
))

/** The signed-in frame: Lakasir's left navigation (store name on top, grouped entries) and a top bar with the actor. */
export function Shell({ me, children }: { me: Me; children: ReactNode }) {
  const router = useRouter()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const [open, setOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const desktop = useIsDesktop()
  const signOut = useRef<HTMLFormElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  // The page scrolls inside the shell, not the window, so the router's scroll reset never reaches it. Reset once the
  // new page has rendered (resolved), not when the path changes: the old page is still on screen while it loads.
  const resolved = useRouterState({ select: (s) => s.resolvedLocation?.pathname })
  useEffect(() => {
    scroller.current?.scrollTo(0, 0)
  }, [resolved])

  const exists = (to: string) => Boolean((router.routesByPath as unknown as Record<string, unknown>)[to])
  const groups = visibleNav(NAV, exists, me.actor.permissions, me.solo)
  const active = activeNav(groups, pathname)
  const tabs = phoneTabs(groups, me.actor.permissions)
  const store = me.tenant.name?.trim() ?? ''
  const canEditStore = me.actor.permissions.includes('catalog.manage')
  const actor = me.actor.kind === 'owner' ? 'Pemilik' : (me.actor.name ?? 'Kasir')

  const storeName = (
    <span className="flex min-w-0 items-center gap-2 px-2 text-lg font-semibold text-default-primary">
      <Icon name="tile-shop" className="size-5 shrink-0 text-default-brand" aria-hidden />
      {store ? (
        <span className="truncate">{store}</span>
      ) : canEditStore ? (
        <Link to="/pengaturan" className="inline-flex min-h-11 items-center truncate underline">
          Isi nama toko
        </Link>
      ) : (
        <span className="truncate">Toko</span>
      )}
    </span>
  )

  const nav = (drawer: boolean, label: string) => (
    <Sidebar
      label={label}
      collapsed={!drawer && collapsed}
      onCollapsedChange={drawer ? undefined : setCollapsed}
      collapseLabel="Ciutkan navigasi"
      {...(drawer ? { open, onOpenChange: setOpen } : {})}
      header={drawer ? storeName : undefined}
    >
      <div className="flex flex-col gap-5">
        {me.solo?.active && (drawer || !collapsed) && (
          <div className="mx-1 rounded-xl border border-default-primary p-3">
            <p className="text-sm font-semibold text-default-primary">Anda menjalankan toko sendiri</p>
            <p className="text-sm text-default-secondary">Menu staf muncul lagi saat Anda menambah staf pertama.</p>
            <Link
              to="/staf/baru"
              onClick={() => setOpen(false)}
              className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-default-brand hover:underline"
            >
              Tambah staf
            </Link>
          </div>
        )}
        {groups.map((g, i) => (
          <div key={g.label ?? i} className="flex flex-col gap-1">
            {g.label && (drawer || !collapsed) && (
              <span className="px-3 pb-1 text-sm font-medium text-default-secondary">{g.label}</span>
            )}
            {g.items.map((item) => (
              <SidebarMenuItem
                key={item.to}
                label={item.label}
                icon={<item.icon className="size-5" aria-hidden />}
                href={item.to}
                linkComponent={RouterLink}
                active={item.to === active}
                collapsed={!drawer && collapsed}
                onClick={() => setOpen(false)}
              />
            ))}
          </div>
        ))}
      </div>
    </Sidebar>
  )

  return (
    <AppShell
      routeKey={pathname}
      header={({ scrolled }) => (
        <Header
          type="dashboard"
          className="bg-default-primary [&>div]:max-w-none"
          scrolled={scrolled}
          leading={
            <span className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                aria-label="Buka navigasi"
                className="inline-flex size-11 items-center justify-center rounded-lg text-default-primary hover:bg-hover-neutral md:hidden"
                onClick={() => setOpen(true)}
              >
                <Icon name="menu" className="size-5" aria-hidden />
              </button>
              {storeName}
            </span>
          }
          actions={
            <>
              {/* A hard POST, so the httpOnly session cookie is cleared server-side and no client state survives. */}
              <form ref={signOut} method="post" action="/keluar" hidden />
              <Menu
                label="Akun"
                align="end"
                trigger={
                  <button
                    type="button"
                    className="flex min-h-11 items-center gap-2 rounded-full py-1 pr-3 pl-1 hover:bg-hover-neutral"
                  >
                    <span className="flex size-8 items-center justify-center rounded-full bg-weak-brand font-semibold text-default-brand">
                      {actor.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="hidden text-sm font-medium text-default-primary sm:inline">{actor}</span>
                  </button>
                }
                items={[
                  { id: 'who', label: `${actor} · ${store}`, disabled: true },
                  {
                    id: 'keluar',
                    label: 'Keluar',
                    icon: <Icon name="logout" className="size-4" aria-hidden />,
                    danger: true,
                    onSelect: () => {
                      clearOfflineCaches()
                      signOut.current?.requestSubmit()
                    },
                  },
                ]}
              />
            </>
          }
        />
      )}
      // One Sidebar at a time: each draws a rail and a drawer, and the copy not in use is already inert/hidden
      // inside it, so screen readers and keyboards meet one menu (two instances meant four menus in the DOM).
      sidebar={desktop ? nav(false, 'Navigasi') : undefined}
      mobileSidebar={desktop ? undefined : nav(true, 'Navigasi')}
      // Design 80: on a phone the main screens are one thumb away; "Menu" opens the full navigation.
      bottomBar={
        desktop ? undefined : (
          <TabBar label="Menu utama">
            {tabs.map((t) => (
              <TabBarItem
                key={t.to}
                label={t.label}
                icon={t.icon}
                href={t.to}
                linkComponent={RouterLink}
                active={t.to === active}
              />
            ))}
            <TabBarItem label="Menu" icon="menu" active={open} aria-expanded={open} onClick={() => setOpen(true)} />
          </TabBar>
        )
      }
    >
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto bg-default-secondary">
        {me.offline && (
          <div className="mx-auto w-full max-w-7xl px-4 pt-4 md:px-8">
            <Alert
              variant="warning"
              role="status"
              action={
                <Button type="text" color="primary" size="small" width="auto" onClick={() => router.invalidate()}>
                  Coba lagi
                </Button>
              }
            >
              {me.offline}
            </Alert>
          </div>
        )}
        <PaymentOutboxFlusher />
        <PurchaseOutboxFlusher />
        {children}
      </div>
    </AppShell>
  )
}
