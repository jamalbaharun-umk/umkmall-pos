import { HeadContent, Outlet, Scripts, createRootRoute, redirect, useMatches, useRouter } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { Toaster } from '@lapak/ui/primitives'
import { Suspense, lazy, useEffect, useState, type ReactNode } from 'react'
import { FeedbackHost } from '@/components/feedback-host'
import { Empty, Page } from '@/components/page'
import { usePauseWhenHidden } from '@/components/illustration'
import { GuideProvider } from '@/components/guide'
import { Shell, type Me } from '@/components/shell'
import { API_DOWN, AUTH_DOWN, api } from '@/lib/api.server'
import { getSessionToken, lastMe, rememberMe } from '@/lib/session.server'
import { onSessionChange, takeToastAfterReload } from '@/lib/session-signal'
import { notifySuccess } from '@/lib/feedback'
import { registerOfflineShell } from '@/lib/offline-shell'
import { sessionKind } from '@/lib/sign-in'
import { THEME_BOOT, applyTheme, followDevice } from '@/lib/theme'
import { BARE_ROUTES, helperMayOpen } from '@/nav'
import appCss from '@/styles/app.css?url'

// Plan 2026-12-11-009: loaded only for an owner, so a till never downloads Clerk.
const ClerkKeepAlive = lazy(() => import('@/components/clerk-keep-alive'))

// Who is signed in, for the shell. Never redirects (the root also renders the sign-in page). When UMKMall or pos-api
// cannot be reached, the shell keeps rendering from the last known answer, flagged `offline` for a banner.
const getMe = createServerFn().handler(async (): Promise<Me | null> => {
  if (!getSessionToken()) return null
  try {
    const res = await api('/tenant/me')
    if (!res.ok) return null
    const me = (await res.json()) as Me
    rememberMe(me)
    return me
  } catch (e) {
    const offline = e instanceof Error && (e.message === AUTH_DOWN || e.message === API_DOWN) ? e.message : null
    const last = offline ? lastMe<Me>() : null
    return last ? { ...last, offline } : null
  }
})

// UMK-2124: whether this browser holds a helper session, read from the cookie (no pos-api call), so the root can send
// a helper to the till before any other screen's loader runs.
const isHelperSession = createServerFn().handler(async () => sessionKind(getSessionToken() ?? '') === 'helper')

export const Route = createRootRoute({
  beforeLoad: async ({ location }) => {
    if (helperMayOpen(location.pathname)) return
    // g69-16: without signal the check cannot reach the server; the root then logged "Error in route match" on every
    // move (a report's "Minggu lalu" offline). The page's own loader says it is offline; pos-api still refuses a helper
    // anything but the till, and the check runs again on the next move with signal.
    if (await isHelperSession().catch(() => false)) throw redirect({ to: '/kasir', replace: true })
  },
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { name: 'theme-color', content: '#6C3BE2' },
      { title: 'Tokolio' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      // Tokolio brand mark (thread "Create Tokolio brand identity"); the .ico serves browsers without SVG icons.
      { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
      { rel: 'icon', href: '/favicon.ico', sizes: '48x48' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
      { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossOrigin: 'anonymous' },
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&display=swap',
      },
    ],
  }),
  loader: () => getMe(),
  staleTime: 5 * 60_000, // router.invalidate() (after sign-in or any save) refreshes it sooner
  component: Root,
  notFoundComponent: () => (
    <Page title="Halaman tidak ditemukan">
      <Empty kind="search" title="Halaman ini tidak ada">Periksa alamatnya, atau kembali lewat menu di samping.</Empty>
    </Page>
  ),
})

function Root() {
  const me = Route.useLoaderData()
  const routeId = useMatches({ select: (m) => m.at(-1)?.routeId ?? '' })
  const bare = BARE_ROUTES.includes(routeId)
  // UMK-2124: a helper session has the sales-only till and its receipts, nothing else (the root's beforeLoad sends it
  // there; pos-api answers 403 anyway).
  const helper = me?.actor.kind === 'helper'
  const router = useRouter()
  useEffect(registerOfflineShell, []) // off-till-08: the till opens with no signal
  useEffect(() => {
    applyTheme() // design 80 S5: Tampilan, per device
    return followDevice()
  }, [])
  usePauseWhenHidden() // design 79: no illustration or skeleton moves while the page is hidden
  // Another tab handed the till over or took it back: reload, so this tab shows nothing of the previous session.
  // Coming back to a tab reads who is signed in again (a swap without the signal, such as an expired handover).
  useEffect(() => {
    const toast = takeToastAfterReload()
    if (toast) notifySuccess(toast)
    const off = onSessionChange(() => window.location.reload())
    const onVisible = () => document.visibilityState === 'visible' && void router.invalidate()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      off()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [router])
  return (
    <RootDocument>
      {/* UMK-2134: guides for every signed-in screen, the bare till included; a helper's one guide is on the device. */}
      {me?.actor.kind === 'owner' && !me.offline && (
        <Suspense fallback={null}>
          <ClerkKeepAlive />
        </Suspense>
      )}
      <GuideProvider enabled={Boolean(me)} helper={helper}>
        {me && !bare && !helper ? (
          <Shell me={me}>
            <Outlet />
          </Shell>
        ) : (
          <Outlet />
        )}
      </GuideProvider>
    </RootDocument>
  )
}

/**
 * R10-a1-02: on a slow network the page is shown (server-rendered) well before it answers taps. This note is in that
 * first HTML and leaves the moment the page is interactive, so a phone that waits is told so.
 */
function BootNote() {
  const [booting, setBooting] = useState(true)
  useEffect(() => setBooting(false), [])
  if (!booting) return null
  return (
    <p
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-2 z-50 mx-auto w-fit rounded-full bg-black/75 px-3 py-1 text-xs text-white print:hidden"
    >
      Memuat…
    </p>
  )
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    // The boot script adds `dark` before React hydrates, so the class differs from the server's on purpose.
    <html lang="id" suppressHydrationWarning>
      <head>
        {/* Design 80 S5: the chosen Tampilan before the first paint, so a dark device never flashes white. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <BootNote />
        <Toaster position="top-center" />
        <FeedbackHost />
        <Scripts />
      </body>
    </html>
  )
}
