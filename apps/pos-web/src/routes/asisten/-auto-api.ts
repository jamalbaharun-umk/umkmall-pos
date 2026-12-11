import { isRedirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { api } from '@/lib/api.server'
import { pageParams } from '@/lib/paging.server'
import {
  ALERT_CHOICES,
  parseHome,
  parseMessage,
  parseMessagePage,
  parseSettings,
  type Home,
  type Message,
  type MessagePage,
  type Settings,
} from './-auto'

// Server functions of Asisten otomatis (design 81). pos-api decides who may see and change what; these only relay.

export type Fail = { ok: false; status: number; code?: string; error: string }
export type Answer<T> = { ok: true; data: T } | Fail

const OFFLINE = 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.'
const UNREADABLE = 'Jawaban server tidak bisa dibaca. Coba lagi.'
const ID = /^[0-9a-f-]{36}$/i

async function call(path: string, init?: { method: 'POST' | 'PUT'; body?: unknown }): Promise<Answer<unknown>> {
  const res = await api(path, {
    method: init?.method ?? 'GET',
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  }).catch((e: unknown) => {
    if (isRedirect(e)) throw e // the session ended: go to sign-in
    return null
  })
  if (!res) return { ok: false, status: 0, error: OFFLINE }
  const body = (await res.json().catch(() => null)) as { message?: unknown; code?: unknown } | null
  if (res.ok) return { ok: true, data: body }
  return {
    ok: false,
    status: res.status,
    code: typeof body?.code === 'string' ? body.code : undefined,
    error: typeof body?.message === 'string' && res.status < 500 ? body.message : 'Aksi ini belum berhasil.',
  }
}

function read<T>(r: Answer<unknown>, parse: (v: unknown) => T | null): Answer<T> {
  if (!r.ok) return r
  const data = parse(r.data)
  return data ? { ok: true, data } : { ok: false, status: 502, error: UNREADABLE }
}

/** Today's cards and the inbox count, for the home page of every signed-in person. */
export const loadAutoHome = createServerFn().handler(
  async (): Promise<Answer<Home>> => read(await call('/assistant/auto/home'), parseHome),
)

export const loadAutoMessages = createServerFn()
  .validator((d: { page?: number; perPage?: number }) => ({
    page: Number.isInteger(d?.page) ? d.page : undefined,
    perPage: Number.isInteger(d?.perPage) ? d.perPage : undefined,
  }))
  .handler(
    async ({ data }): Promise<Answer<MessagePage>> =>
      read(await call(`/assistant/auto/messages?${pageParams(data.page, data.perPage)}`), parseMessagePage),
  )

export const loadAutoSettings = createServerFn().handler(
  async (): Promise<Answer<Settings>> => read(await call('/assistant/auto'), parseSettings),
)

type SettingsInput = Omit<Settings, 'aiEnabled' | 'monthlyEstimate'>
const KINDS = ALERT_CHOICES.map((c) => c.kind as string)

export const saveAutoSettings = createServerFn({ method: 'POST' })
  .validator(
    (d: SettingsInput): SettingsInput => ({
      enabled: d?.enabled === true,
      summary: d?.summary === true,
      alerts: d?.alerts === true,
      promo: d?.promo === true,
      hour: Number(d?.hour),
      alertKinds: (Array.isArray(d?.alertKinds) ? d.alertKinds : []).filter((k) => KINDS.includes(k)),
      monthlyCap: Number(d?.monthlyCap),
    }),
  )
  .handler(
    async ({ data }): Promise<Answer<Settings>> =>
      read(await call('/assistant/auto', { method: 'PUT', body: data }), parseSettings),
  )

export const dismissAutoPrompt = createServerFn({ method: 'POST' }).handler(async (): Promise<Answer<null>> => {
  const r = await call('/assistant/auto/prompt/dismiss', { method: 'POST' })
  return r.ok ? { ok: true, data: null } : r
})

export const markAutoSeen = createServerFn({ method: 'POST' }).handler(async (): Promise<{ ok: boolean }> => {
  const r = await call('/assistant/auto/seen', { method: 'POST' })
  return { ok: r.ok }
})

/** "Coba lagi" (owner): makes a failed message now; it costs credits only when it is made. */
export const retryAutoMessage = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => {
    if (typeof d?.id !== 'string' || !ID.test(d.id)) throw new Error('Pesan tidak valid')
    return { id: d.id }
  })
  .handler(
    async ({ data }): Promise<Answer<Message | null>> => {
      const r = await call(`/assistant/auto/messages/${data.id}/retry`, { method: 'POST' })
      if (!r.ok) return r
      return { ok: true, data: parseMessage(r.data) }
    },
  )
