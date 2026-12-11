import { describe, expect, it } from 'vitest'
import {
  creditsText,
  dayLabel,
  draftOfPart,
  parseDraft,
  recordedAs,
  failureOf,
  MAX_CHATS,
  MAX_CONVERSATION_CHARS,
  MAX_MESSAGES,
  parseChats,
  quotaState,
  requestMessages,
  secondsText,
  stepLabel,
  suggestionsFor,
  titleOf,
  upsertChat,
  type ChatMessageLike,
  type SavedChat,
} from './-assistant'

const msg = (i: number, role: 'user' | 'assistant', text: string, extra: object[] = []): ChatMessageLike => ({
  id: `m${i}`,
  role,
  parts: [...extra, { type: 'text', text }] as ChatMessageLike['parts'],
})

describe('Asisten POS screen logic (design 73)', () => {
  it('names a tool step in everyday words, never the tool name', () => {
    expect(stepLabel('sales_report')).toBe('Membaca laporan penjualan')
    expect(stepLabel('something_new')).toBe('Membaca data toko')
  })

  it('suggests only questions the asker may have answered: a cashier gets no report questions', () => {
    const cashier = suggestionsFor((p) => p === 'sales.create' || p === 'receivables.manage')
    expect(cashier).not.toContain('Bagaimana penjualan hari ini?')
    expect(cashier).toContain('Berapa kasbon yang telat?')
    expect(suggestionsFor(() => true)).toHaveLength(4)
  })

  it('reads the quota: off, empty, low at 20 credits and below, ok', () => {
    const q = (availableCredits: number, enabled = true) => ({ enabled, writeEnabled: false, availableCredits, freeCreditsMonthly: 30 })
    expect(quotaState(q(100, false))).toBe('off')
    expect(quotaState(q(0))).toBe('empty')
    expect(quotaState(q(20))).toBe('low')
    expect(quotaState(q(21))).toBe('ok')
    expect(creditsText(1240)).toBe('1.240 kredit')
  })

  it('writes seconds as the design does', () => {
    expect(secondsText(1200)).toBe('1,2 dtk')
    expect(secondsText(12_400)).toBe('12 dtk')
  })

  it('sends only the text of each message, newest first within the caps, starting with the person', () => {
    const tool = { type: 'tool-sales_report', state: 'output-available', output: { big: 'x'.repeat(30_000) } }
    const out = requestMessages([msg(0, 'user', 'halo'), msg(1, 'assistant', 'Hai', [tool]), msg(2, 'user', 'lagi')])
    expect(out).toEqual([msg(0, 'user', 'halo'), msg(1, 'assistant', 'Hai'), msg(2, 'user', 'lagi')])

    const many = Array.from({ length: 60 }, (_, i) => msg(i, i % 2 === 0 ? 'user' : 'assistant', `t${i}`))
    many.push(msg(60, 'user', 'akhir'))
    const kept = requestMessages(many)
    expect(kept.length).toBeLessThanOrEqual(MAX_MESSAGES)
    expect(kept[0].role).toBe('user')
    expect(kept.at(-1)?.parts[0].text).toBe('akhir')

    const long = Array.from({ length: 12 }, (_, i) => msg(i, i % 2 === 0 ? 'user' : 'assistant', 'y'.repeat(3_900)))
    long.push(msg(12, 'user', 'z'))
    const total = requestMessages(long).reduce((n, m) => n + (m.parts[0].text?.length ?? 0), 0)
    expect(total).toBeLessThanOrEqual(MAX_CONVERSATION_CHARS)
  })

  it("shows the server's words for a refused turn, and plain words for a dropped connection", () => {
    expect(failureOf(new Error(JSON.stringify({ message: 'Kuota asisten habis.', code: 'quota_exhausted' })))).toEqual({
      code: 'quota_exhausted',
      message: 'Kuota asisten habis.',
    })
    expect(failureOf(new Error('fetch failed')).code).toBeNull()
  })

  it('keeps conversations newest first, at most 30, never an empty one, and survives a broken store', () => {
    const chat = (id: string, at: number, ask = true): SavedChat => ({
      id,
      title: id,
      updatedAt: at,
      messages: ask ? [msg(0, 'user', id)] : [],
    })
    let list: SavedChat[] = []
    for (let i = 0; i < 35; i++) list = upsertChat(list, chat(`c${i}`, i))
    expect(list).toHaveLength(MAX_CHATS)
    expect(list[0].id).toBe('c34')
    expect(upsertChat(list, chat('empty', 99, false)).some((c) => c.id === 'empty')).toBe(false)
    expect(parseChats('{nope')).toEqual([])
    expect(parseChats(JSON.stringify([{ id: 1 }, chat('ok', 1)]))).toHaveLength(1)
    expect(titleOf([msg(0, 'user', 'Bagaimana penjualan minggu ini dibanding minggu lalu di toko?')])).toMatch(/…$/)
  })

  it('labels the history by store day', () => {
    const now = Date.parse('2026-12-11T05:00:00Z')
    expect(dayLabel(now - 3_600_000, now)).toBe('Hari ini')
    expect(dayLabel(now - 86_400_000, now)).toBe('Kemarin')
    expect(dayLabel(Date.parse('2026-12-07T05:00:00Z'), now)).toMatch(/7/)
  })
})

describe('drafts (A3)', () => {
  const raw = {
    id: '11111111-1111-4111-8111-111111111111',
    tool: 'record_expense',
    title: 'Catat pengeluaran ini?',
    rows: [{ label: 'Jumlah', value: 'Rp25.000' }, { label: 1, value: 'x' }],
    status: 'pending',
    message: null,
  }
  it('reads a draft from a finished tool step only, dropping malformed rows', () => {
    expect(draftOfPart({ state: 'input-available', output: { draft: raw } })).toBeNull()
    expect(draftOfPart({ state: 'output-available', output: { error: 'x' } })).toBeNull()
    const d = draftOfPart({ state: 'output-available', output: { draft: raw } })
    expect(d?.rows).toEqual([{ label: 'Jumlah', value: 'Rp25.000' }])
    expect(parseDraft({ ...raw, status: 'weird' })?.status).toBe('pending')
    expect(parseDraft({ id: 1 })).toBeNull()
  })
  it('names who records it: the assistant and the person', () => {
    expect(recordedAs('Rina', false)).toBe('Asisten POS (Rina)')
    expect(recordedAs(null, true)).toBe('Asisten POS (Pemilik)')
    expect(recordedAs('  ', false)).toBe('Asisten POS (Staf)')
  })
  it('labels the drafting steps in everyday words', () => {
    expect(stepLabel('record_expense')).toBe('Menyusun draf pengeluaran')
  })
})
