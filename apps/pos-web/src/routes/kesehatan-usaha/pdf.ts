import { createFileRoute, isRedirect } from '@tanstack/react-router'
import { api } from '@/lib/api.server'
import { periodOf } from '@/lib/business-health'

// Design 72 r2: the bank PDF "Rapor usaha", owner only (pos-api answers 403 to anyone else). Streamed through the
// session; the file name, document number and seal flag are passed on as pos-api sets them.
export const Route = createFileRoute('/kesehatan-usaha/pdf')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const months = periodOf(new URL(request.url).searchParams.get('months'))
        const res = await api(`/reports/business-health/pdf?months=${months}`).catch((e: unknown) => {
          if (isRedirect(e)) throw e
          return null
        })
        if (!res) return Response.json({ message: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }, { status: 502 })
        if (res.status === 403)
          return Response.json({ message: 'PDF rapor untuk bank hanya bisa diunduh oleh pemilik.' }, { status: 403 })
        if (res.status === 503 || res.status === 422) {
          const body = (await res.json().catch(() => null)) as { message?: string } | null
          return Response.json(
            { message: body?.message ?? 'PDF belum bisa dibuat. Coba lagi sebentar lagi.' },
            { status: res.status },
          )
        }
        if (!res.ok) return Response.json({ message: 'PDF belum bisa dibuat. Coba lagi sebentar lagi.' }, { status: 502 })
        return new Response(res.body, {
          headers: {
            'content-type': 'application/pdf',
            'content-disposition': res.headers.get('content-disposition') ?? 'attachment; filename="rapor-usaha.pdf"',
            'cache-control': 'no-store',
          },
        })
      },
    },
  },
})
