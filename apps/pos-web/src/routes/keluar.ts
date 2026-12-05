import { createFileRoute } from '@tanstack/react-router'
import { endOwnerSession, sameOriginRequest } from '@/lib/session.server'
import { afterSignOut, seeOther } from '@/lib/sign-in'

// Sign out of the POS: ends the POS's own UMKMall session (the owner's web and app sessions stay), drops the session
// cookies and lands on the sign-in page. The device binding cookie stays (U4).
export const Route = createFileRoute('/keluar')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Only the POS's own pages may sign this browser out: another site's form gets 403 (security audit 2026-12-04).
        if (!sameOriginRequest()) return new Response(null, { status: 403 })
        // `ke` picks the landing page (`afterSignOut`): the sign-in, or the cashier picker for "Ganti kasir".
        const form = await request.formData().catch(() => null)
        await endOwnerSession()
        return seeOther(afterSignOut(form?.get('ke')))
      },
    },
  },
})
