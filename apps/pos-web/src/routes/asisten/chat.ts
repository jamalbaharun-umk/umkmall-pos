import { createFileRoute, isRedirect } from '@tanstack/react-router'
import { api } from '@/lib/api.server'
import { sameOriginRequest } from '@/lib/session.server'

/**
 * How long one answer may stream: every model step and tool call of the turn (pos-api runs at most six). The screen's
 * own "Hentikan" ends it sooner; the person leaving ends it at once (the abort reaches pos-api, which charges only what
 * was used).
 */
export const CHAT_STREAM_MS = 180_000
/** Far above a 40-message conversation of text (40,000 characters): the screen sends text parts only. */
const MAX_BODY_BYTES = 200_000

const json = (status: number, message: string, code?: string) =>
  Response.json(code ? { message, code } : { message }, { status })

// Design 73 (Asisten POS): the browser's useChat posts here; the turn streams back from pos-api's POST /assistant/chat
// through the session, as the AI SDK UI message stream.
export const Route = createFileRoute('/asisten/chat')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!sameOriginRequest()) return json(403, 'Permintaan ditolak.')
        const body = await request.text()
        if (new TextEncoder().encode(body).length > MAX_BODY_BYTES)
          return json(422, 'Percakapan terlalu panjang. Mulai percakapan baru.', 'conversation_too_long')
        const res = await api(
          '/assistant/chat',
          { method: 'POST', body, signal: request.signal },
          { timeoutMs: CHAT_STREAM_MS },
        ).catch((e: unknown) => {
          if (isRedirect(e)) throw e
          return null
        })
        if (!res) return json(502, 'Sambungan ke server terputus. Pertanyaan Anda tersimpan.', 'offline')
        if (!res.ok) {
          const err = (await res.json().catch(() => null)) as { message?: unknown; code?: unknown } | null
          const message = typeof err?.message === 'string' && err.message ? err.message : 'Asisten belum bisa menjawab. Coba lagi.'
          return json(res.status, message, typeof err?.code === 'string' ? err.code : undefined)
        }
        return new Response(res.body, {
          headers: {
            'content-type': 'text/event-stream',
            'cache-control': 'no-cache, no-transform',
            'x-vercel-ai-ui-message-stream': 'v1',
            'x-accel-buffering': 'no',
          },
        })
      },
    },
  },
})
