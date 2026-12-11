import { Alert, Button } from '@lapak/ui/primitives'
import { ClerkProvider, useAuth, useClerk } from '@clerk/react'
import { useEffect, useRef, useState } from 'react'
import { showError } from '@/lib/feedback'
import { forgetTillCopy } from '@/lib/offline-shell'
import { signInWithClerk } from './-clerk-api'

/** Where Clerk sends the browser back after Google, before it lands on the sign-in page again. */
export const SSO_CALLBACK = '/masuk/sso'

const PARKED =
  'Perangkat ini sedang dipakai pembantu. Kembali ke pemilik dengan PIN di kasir, atau masuk lagi dengan akun Google pemilik.'

/**
 * The owner's sign-in through Clerk (plan 2026-12-11-009). "Masuk dengan Google" goes to Google through Clerk and
 * comes back here; a browser that already has a Clerk session (back from Google, or the POS session ran out) goes on
 * without a click. After Keluar or "Masuk lagi" (`signOutFirst`) Clerk is signed out first, so the next sign-in is a
 * real one (a fresh sign-in is what the owner's PIN needs).
 */
export function ClerkSignIn({ publishableKey, signOutFirst }: { publishableKey: string; signOutFirst: boolean }) {
  return (
    <ClerkProvider publishableKey={publishableKey} afterSignOutUrl="/">
      <ClerkSignInInner signOutFirst={signOutFirst} />
    </ClerkProvider>
  )
}

function ClerkSignInInner({ signOutFirst }: { signOutFirst: boolean }) {
  const clerk = useClerk()
  const { isLoaded, isSignedIn, getToken } = useAuth()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string>()
  const started = useRef(false)

  useEffect(() => {
    if (!isLoaded || started.current) return
    started.current = true
    if (signOutFirst && isSignedIn) {
      void clerk.signOut().catch(() => undefined)
      return
    }
    if (isSignedIn) void carryOn()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when Clerk has loaded
  }, [isLoaded])

  /** Hands Clerk's session token to the POS, which answers its own session. */
  async function carryOn() {
    setBusy(true)
    setNotice(undefined)
    try {
      const token = await getToken()
      if (!token) return
      const r = await signInWithClerk({ data: { token } })
      if (r.ok) {
        await forgetTillCopy() // the offline /kasir copy of whoever used this browser before
        return window.location.assign(r.landing) // a full load, so the shell reads the new session
      }
      if (r.code === 'session_parked') {
        await clerk.signOut().catch(() => undefined)
        return setNotice(PARKED)
      }
      if (r.status === 401) {
        // Clerk's session is not one the POS accepts (ended, or another app's): start again from Google.
        await clerk.signOut().catch(() => undefined)
        return setNotice('Sesi masuk sudah berakhir. Masuk lagi dengan akun Google.')
      }
      showError(r, { action: 'masuk', retry: () => void carryOn() })
    } catch (error) {
      showError(error, { action: 'masuk', retry: () => void carryOn() })
    } finally {
      setBusy(false)
    }
  }

  async function google() {
    setBusy(true)
    try {
      const signIn = clerk.client?.signIn
      if (!signIn) throw new Error('Layanan masuk belum siap. Coba lagi sebentar lagi.')
      // `select_account`: Google asks which account, so a shared device never signs in as the last person by accident.
      await signIn.authenticateWithRedirect({
        strategy: 'oauth_google',
        redirectUrl: SSO_CALLBACK,
        redirectUrlComplete: '/',
        oidcPrompt: 'select_account',
      })
    } catch (error) {
      setBusy(false)
      showError(error, { action: 'membuka Google', retry: () => void google() })
    }
  }

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold text-default-primary">Masuk ke Tokolio</h1>
        <p className="text-sm text-default-secondary">Pemilik toko masuk dengan akun Google. Toko baru dibuat saat pertama masuk.</p>
      </div>
      {notice && (
        <Alert variant="info" className="w-full text-left">
          {notice}
        </Alert>
      )}
      <Button type="primary" color="primary" width="full" disabled={!isLoaded || busy} onClick={() => void google()}>
        {!isLoaded ? 'Menyiapkan...' : busy ? 'Memproses...' : 'Masuk dengan Google'}
      </Button>
    </>
  )
}
