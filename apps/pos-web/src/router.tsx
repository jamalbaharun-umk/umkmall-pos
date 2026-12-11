import { createRouter as createTanStackRouter } from '@tanstack/react-router'
import { PageError } from './components/page'
import { routeTree } from './routeTree.gen'

export function getRouter() {
  // Design 79: a page loader shows only after 0.3 s and then stays at least 0.6 s, so a quick page never flashes it.
  return createTanStackRouter({
    routeTree,
    defaultPreload: 'intent',
    scrollRestoration: true,
    defaultErrorComponent: PageError,
    defaultPendingMs: 300,
    defaultPendingMinMs: 600,
  })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
