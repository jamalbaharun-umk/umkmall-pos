import { createFileRoute, isRedirect } from '@tanstack/react-router'
import { api } from '@/lib/api.server'
import { periodOf } from '@/lib/business-health'

// Design 72: streams pos-api's "Kesehatan usaha" CSV through the session (the browser never holds the pos-api token).
export const Route = createFileRoute('/kesehatan-usaha/csv')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const months = periodOf(new URL(request.url).searchParams.get('months'))
        const res = await api(`/reports/business-health/csv?months=${months}`).catch((e: unknown) => {
          if (isRedirect(e)) throw e
          return null
        })
        if (!res) return Response.json({ message: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }, { status: 502 })
        if (res.status === 403) return Response.json({ message: 'Anda tidak punya izin melihat laporan.' }, { status: 403 })
        if (!res.ok) return Response.json({ message: 'Rapor belum bisa diunduh, coba lagi.' }, { status: 502 })
        return new Response(res.body, {
          headers: {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': 'attachment; filename="kesehatan-usaha.csv"',
            'cache-control': 'no-store',
          },
        })
      },
    },
  },
})
