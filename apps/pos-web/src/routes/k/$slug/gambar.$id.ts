import { createFileRoute } from '@tanstack/react-router'
import { getRequestHeader, getRequestIP } from '@tanstack/react-start/server'
import { buildForwardedFor } from '@/lib/pairing'
import { posApiUrl } from '@/lib/session.server'

// G2b: a product photo on the public catalogue, relayed without a session (pos-api shows only "Siap tampil" products
// of an open catalogue).
export const Route = createFileRoute('/k/$slug/gambar/$id')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const headers: Record<string, string> = {}
        const forwarded = buildForwardedFor(getRequestHeader('x-forwarded-for'), getRequestIP() ?? undefined)
        if (forwarded) headers['x-forwarded-for'] = forwarded
        const path = `/public/catalog/${encodeURIComponent(params.slug)}/products/${encodeURIComponent(params.id)}/image`
        const res = await fetch(`${posApiUrl()}${path}`, { headers, signal: AbortSignal.timeout(15_000) }).catch(() => null)
        if (!res?.ok) return new Response(null, { status: res?.status === 429 ? 429 : 404 })
        return new Response(res.body, {
          headers: {
            'content-type': res.headers.get('content-type') ?? 'application/octet-stream',
            'x-content-type-options': 'nosniff',
            'cache-control': 'public, max-age=300',
          },
        })
      },
    },
  },
})
