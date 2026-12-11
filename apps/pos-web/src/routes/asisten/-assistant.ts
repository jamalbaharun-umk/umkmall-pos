// Asisten POS chat (design 73 v5): the screen's pure logic, kept apart from React so it is tested on its own.

/** What one tool step reads, in everyday words (design 73: no tool names or technical codes on screen). */
export const STEP_LABELS: Record<string, string> = {
  store_summary: 'Membaca ringkasan toko',
  sales_report: 'Membaca laporan penjualan',
  product_report: 'Membaca laporan produk',
  profit_loss: 'Menghitung laba rugi',
  business_alerts: 'Memeriksa hal yang perlu perhatian',
  business_health: 'Membaca kesehatan usaha',
  search_products: 'Mencari produk',
  get_product_stock: 'Mengecek stok',
  list_categories: 'Membaca kategori produk',
  current_shift: 'Mengecek sesi kasir',
  list_receivables: 'Membaca daftar kasbon',
}

export function stepLabel(tool: string): string {
  return STEP_LABELS[tool] ?? 'Membaca data toko'
}

/** The four questions of the empty screen (design 73, screen 1), only those the asker's permissions can answer. */
export function suggestionsFor(can: (permission: string) => boolean): string[] {
  const all: { text: string; permission?: string }[] = [
    { text: 'Bagaimana penjualan hari ini?', permission: 'reports.view' },
    { text: 'Stok apa yang menipis?' },
    { text: 'Berapa kasbon yang telat?', permission: 'receivables.manage' },
    { text: 'Produk apa yang paling laku minggu ini?', permission: 'reports.view' },
    { text: 'Apakah sesi kasir saya sudah dibuka?', permission: 'sales.create' },
    { text: 'Berapa harga dan stok kopi susu?' },
  ]
  return all
    .filter((s) => !s.permission || can(s.permission))
    .map((s) => s.text)
    .slice(0, 4)
}

/** The warning shows from this many credits down (design 73, screen 17: "peringatan muncul pada 20 kredit"). */
export const LOW_QUOTA_CREDITS = 20

export type Quota = {
  enabled: boolean
  availableCredits: number
  freeCreditsMonthly: number
}

export type QuotaState = 'off' | 'empty' | 'low' | 'ok'

export function quotaState(q: Quota): QuotaState {
  if (!q.enabled) return 'off'
  if (q.availableCredits <= 0) return 'empty'
  if (q.availableCredits <= LOW_QUOTA_CREDITS) return 'low'
  return 'ok'
}

export function creditsText(n: number): string {
  return `${Math.max(0, Math.floor(n)).toLocaleString('id-ID')} kredit`
}

/** Seconds as the design writes them: "12 dtk", "1,2 dtk" under 10 seconds. */
export function secondsText(ms: number): string {
  const s = Math.max(0, ms) / 1000
  if (s < 10) return `${s.toLocaleString('id-ID', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} dtk`
  return `${Math.round(s)} dtk`
}

// The server's caps (pos-api assistant.controller.ts): the screen trims before sending, so a long conversation keeps
// working instead of answering "Percakapan terlalu panjang".
export const MAX_MESSAGES = 40
export const MAX_MESSAGE_CHARS = 4_000
export const MAX_CONVERSATION_CHARS = 40_000

type Part = { type: string; text?: string }
export type ChatMessageLike = { id: string; role: 'user' | 'assistant' | 'system'; parts: Part[] }

/**
 * What the server is sent for a turn: the text of each message only (tool results stay on the screen, the server reads
 * the store again), the newest messages that fit the caps, starting with one from the person.
 */
export function requestMessages(messages: ChatMessageLike[]): ChatMessageLike[] {
  const plain = messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({
      id: m.id,
      role: m.role,
      parts: [
        {
          type: 'text',
          text: m.parts
            .filter((p) => p.type === 'text' && typeof p.text === 'string')
            .map((p) => p.text)
            .join('')
            .slice(0, MAX_MESSAGE_CHARS),
        },
      ],
    }))
    .filter((m) => m.parts[0].text.trim() !== '')
  const kept: ChatMessageLike[] = []
  let chars = 0
  for (let i = plain.length - 1; i >= 0 && kept.length < MAX_MESSAGES; i--) {
    const n = plain[i].parts[0].text?.length ?? 0
    if (chars + n > MAX_CONVERSATION_CHARS) break
    chars += n
    kept.unshift(plain[i])
  }
  while (kept.length > 0 && kept[0].role !== 'user') kept.shift()
  return kept
}

export type ChatFailure = { code: string | null; message: string }

/** The words of a failed turn. useChat throws the response body as the message; pos-web answers `{ message, code }`. */
export function failureOf(error: unknown): ChatFailure {
  const raw = error instanceof Error ? error.message : ''
  try {
    const body = JSON.parse(raw) as { message?: unknown; code?: unknown }
    if (typeof body.message === 'string' && body.message)
      return { code: typeof body.code === 'string' ? body.code : null, message: body.message }
  } catch {
    // not our JSON: a dropped connection
  }
  return { code: null, message: 'Sambungan ke server terputus. Pertanyaan Anda tersimpan.' }
}

// Conversations stay on this device only (the server keeps nothing of them), per signed-in person: see
// lib/scoped-store.ts (wiped at sign-out).
export const CHATS_KEY = 'pos.assistant-chats.v1'
export const MAX_CHATS = 30

export type SavedChat = { id: string; title: string; updatedAt: number; messages: ChatMessageLike[] }

export function titleOf(messages: ChatMessageLike[]): string {
  const first = messages.find((m) => m.role === 'user')
  const text = first?.parts.find((p) => p.type === 'text')?.text?.trim() ?? ''
  if (!text) return 'Percakapan baru'
  return text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text
}

export function parseChats(raw: string | null): SavedChat[] {
  if (!raw) return []
  try {
    const list = JSON.parse(raw) as unknown
    if (!Array.isArray(list)) return []
    return list.filter(
      (c): c is SavedChat =>
        !!c &&
        typeof c === 'object' &&
        typeof (c as SavedChat).id === 'string' &&
        typeof (c as SavedChat).updatedAt === 'number' &&
        Array.isArray((c as SavedChat).messages),
    )
  } catch {
    return []
  }
}

/** The list with `chat` saved (newest first, at most MAX_CHATS); a chat without a question is not kept. */
export function upsertChat(list: SavedChat[], chat: SavedChat): SavedChat[] {
  const rest = list.filter((c) => c.id !== chat.id)
  if (!chat.messages.some((m) => m.role === 'user')) return rest
  return [chat, ...rest].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CHATS)
}

/** "Hari ini", "Kemarin" or the date, for the history list. */
export function dayLabel(at: number, now: number = Date.now()): string {
  const day = (t: number) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })
  if (day(at) === day(now)) return 'Hari ini'
  if (day(at) === day(now - 86_400_000)) return 'Kemarin'
  return new Date(at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' })
}
