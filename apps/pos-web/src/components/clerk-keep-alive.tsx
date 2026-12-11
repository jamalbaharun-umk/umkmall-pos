import { ClerkProvider } from '@clerk/react'
import { useEffect, useState } from 'react'
import { getClerkKey } from '@/routes/-clerk-api'

/**
 * Plan 2026-12-11-009: while an owner who signed in through Clerk uses the POS, Clerk keeps its session token on this
 * domain current, so the POS session refreshes without sending the owner back to the sign-in page. Renders nothing;
 * without signal Clerk just does not load, and the next refresh falls back to the sign-in page.
 */
export default function ClerkKeepAlive() {
  const [key, setKey] = useState<string | null>(null)
  useEffect(() => {
    if (!navigator.onLine) return
    let live = true
    void getClerkKey()
      .then((k) => live && setKey(k))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  return key ? <ClerkProvider publishableKey={key}>{null}</ClerkProvider> : null
}
