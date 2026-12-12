import { Alert, Button } from '@lapak/ui/primitives'
import { Card } from '@lapak/ui/compositions'
import { failureText } from '@/lib/sign-in'
import { ClerkSignIn } from './-clerk-sign-in'
import { SignInBackdrop } from '@/components/sign-in-backdrop'

/**
 * Lakasir's login card. The owner signs in with Google through Clerk (plan 2026-12-11-009; the WhatsApp sign-in of
 * UMK-2065 is gone); a cashier signs in with a PIN. Success lands with the "Berhasil masuk" toast.
 */
export function OwnerSignIn({
  failed,
  devSignIn,
  clerkKey = null,
  clerkSignOut = false,
}: {
  failed?: number
  devSignIn: boolean
  /** Clerk's publishable key; null where owner sign-in is not set up (the cashier PIN still works). */
  clerkKey?: string | null
  clerkSignOut?: boolean
}) {
  return (
    <SignInBackdrop>
      <Card variant="outlined" padding="large" className="flex w-full max-w-md flex-col items-center gap-5 bg-default-primary text-center shadow-xl">
        <img src="/tokolio-logo.svg" alt="Tokolio" width={174} height={32} className="h-8 w-auto" />
        {failed !== undefined && (
          <Alert variant="danger" className="w-full text-left">
            {failureText(failed)}
          </Alert>
        )}
        {clerkKey ? (
          <ClerkSignIn publishableKey={clerkKey} signOutFirst={clerkSignOut} />
        ) : (
          <>
            <h1 className="text-2xl font-bold text-default-primary">Masuk ke Tokolio</h1>
            <Alert variant="info" className="w-full text-left">
              Masuk pemilik toko belum diatur di lingkungan ini. Kasir tetap bisa masuk dengan PIN.
            </Alert>
          </>
        )}
        <Button asChild type="outline" color="primary" width="full">
          <a href="/kasir/masuk">Masuk sebagai kasir (PIN)</a>
        </Button>
        {devSignIn && (
          <form method="post" action="/masuk/dev" className="w-full">
            <Button htmlType="submit" type="outline" color="primary" width="full">
              Masuk (pengembangan)
            </Button>
          </form>
        )}
      </Card>
    </SignInBackdrop>
  )
}
