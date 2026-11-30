import { createFileRoute } from '@tanstack/react-router'
import { api } from '@/lib/api.server'

// a7-05: a replaced photo keeps its address, so the browser asks again each time (no-cache).
// The receipt photo needs the POS session, which only this server holds, so <img> loads it through here.
export const Route = createFileRoute('/pengeluaran/foto/$id')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const res = await api(`/expenses/${encodeURIComponent(params.id)}/photo`).catch(() => null)
        if (!res?.ok) return new Response(null, { status: res?.status === 404 ? 404 : 401 })
        return new Response(res.body, {
          headers: {
            'content-type': res.headers.get('content-type') ?? 'application/octet-stream',
            'x-content-type-options': 'nosniff',
            'cache-control': 'private, no-cache',
          },
        })
      },
    },
  },
})
