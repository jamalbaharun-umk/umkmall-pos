import { Button } from '@lapak/ui/primitives'
import { AuthenticateWithRedirectCallback, ClerkProvider } from '@clerk/react'
import { createFileRoute } from '@tanstack/react-router'
import { Empty, Page, PageError, PageLoading } from '@/components/page'
import { getClerkKey } from '../-clerk-api'

// Plan 2026-12-11-009: Google sends the owner back here through Clerk. Clerk finishes its sign-in (or makes the Clerk
// account of a new owner) and goes on to `/`, where the POS sign-in takes over without a click.
export const Route = createFileRoute('/masuk/sso')({
  loader: () => getClerkKey(),
  component: SsoCallback,
  pendingComponent: PageLoading,
  errorComponent: PageError,
})

function SsoCallback() {
  const key = Route.useLoaderData()
  if (!key)
    return (
      <Page title="Masuk">
        <Empty
          kind="search"
          title="Masuk dengan Google belum diatur"
          action={
            <Button asChild type="outline" color="primary" width="auto">
              <a href="/">Kembali</a>
            </Button>
          }
        >
          Lingkungan ini belum memakai masuk dengan Google.
        </Empty>
      </Page>
    )
  return (
    <ClerkProvider publishableKey={key} afterSignOutUrl="/">
      <PageLoading />
      <AuthenticateWithRedirectCallback signInFallbackRedirectUrl="/" signUpFallbackRedirectUrl="/" />
    </ClerkProvider>
  )
}
