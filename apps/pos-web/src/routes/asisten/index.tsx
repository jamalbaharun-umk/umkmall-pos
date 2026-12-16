import { useChat } from '@ai-sdk/react'
import { createFileRoute, getRouteApi, Link } from '@tanstack/react-router'
import {
  Alert,
  Button,
  ChatComposer,
  ChatMessage,
  ChatMessageBubble,
  ChatMessageList,
  ChatSendButton,
  ChatThread,
  ChatVoiceButton,
  Icon,
} from '@lapak/ui/primitives'
import { DefaultChatTransport, type UIMessage } from 'ai'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { Page, PageError, PageLoading } from '@/components/page'
import { useActorId, useCan, useIsOwner } from '@/components/shell'
import { notifySuccess, showError } from '@/lib/feedback'
import { scopedStore } from '@/lib/scoped-store'
import { loadQuota, type QuotaResult } from './-api'
import { DraftCard } from './-draft-card'
import { useVoice, voiceBanner } from './-voice'
import { HandoffBanner, HandoverCard, PersonaPicker, WaCard } from './-persona-cards'
import { loadPersonas, type PersonasResult } from './-personas-api'
import {
  answererOf,
  creditsUsedOf,
  answererText,
  firstChoice,
  handoverOfPart,
  waMessageOfPart,
  type Handover,
  type PersonaId,
  type WaMessage,
} from './-personas'
import {
  CHATS_KEY,
  creditsText,
  dayLabel,
  draftOfPart,
  failureOf,
  parseChats,
  quotaState,
  recordedAs,
  requestMessages,
  secondsText,
  stepLabel,
  suggestionsFor,
  titleOf,
  upsertChat,
  type ChatMessageLike,
  type Draft,
  type Quota,
  type SavedChat,
} from './-assistant'

// Design 73 v5 (owner approved 2026-12-11): Asisten POS chat. AI SDK useChat drives the turn; every piece on screen is
// @umkmall/ui. Writes (A3) come as drafts the asker saves with Simpan; buying credits comes with A4.

export const Route = createFileRoute('/asisten/')({
  loader: async () => {
    const [quota, personas] = await Promise.all([
      loadQuota(),
      loadPersonas().catch((): PersonasResult => ({ ok: false, status: 0 })),
    ])
    return { quota, personas }
  },
  component: AssistantPage,
  pendingComponent: PageLoading,
  errorComponent: PageError,
})

const root = getRouteApi('__root__')

type Timing = { sentAt: number; firstTextAt?: number; steps: Record<string, { start: number; end?: number }> }

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now())
}

function storage() {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function useOnline(): boolean {
  const [online, setOnline] = useState(true)
  useEffect(() => {
    const set = () => setOnline(navigator.onLine)
    set()
    window.addEventListener('online', set)
    window.addEventListener('offline', set)
    return () => {
      window.removeEventListener('online', set)
      window.removeEventListener('offline', set)
    }
  }, [])
  return online
}

function AssistantPage() {
  const loaded = Route.useLoaderData() as { quota: QuotaResult; personas: PersonasResult }
  const first = loaded.quota
  const personas = loaded.personas.ok ? loaded.personas.personas : []
  const me = root.useLoaderData() as { tenant: { id: string }; actor?: { name: string | null } } | null
  const actorId = useActorId()
  const isOwner = useIsOwner()
  const canReports = useCan('reports.view')
  const canKasbon = useCan('receivables.manage')
  const canSell = useCan('sales.create')
  const online = useOnline()

  const store = useMemo(() => scopedStore(storage(), `${me?.tenant.id ?? ''}:${actorId}`), [me?.tenant.id, actorId])
  // Read after hydration: the server has no device storage, so the first render must match its empty list.
  const [chats, setChats] = useState<SavedChat[]>([])
  useEffect(() => setChats(parseChats(store?.getItem(CHATS_KEY) ?? null)), [store])
  const [chatId, setChatId] = useState(newId)
  const [showHistory, setShowHistory] = useState(false)
  const [quota, setQuota] = useState<Quota | null>(first.ok ? first.quota : null)
  const [draft, setDraft] = useState('')
  const voice = useVoice(setDraft, draft, online)
  const [stopped, setStopped] = useState<Set<string>>(new Set())
  const timings = useRef<Record<string, Timing>>({})
  // Design 82: who answers. Null = no preset assistant for this person: the general assistant answers as before.
  const [choice, setChoice] = useState<'auto' | PersonaId | null>(() => firstChoice(personas))
  const [handoff, setHandoff] = useState<{ from: PersonaId; fromName: string; summary: string } | null>(null)
  const turn = useRef<{ choice: typeof choice; handoff: typeof handoff }>({ choice, handoff })
  turn.current = { choice, handoff }
  const [, tick] = useState(0)

  const refreshQuota = useCallback(async () => {
    const r = await loadQuota().catch(() => null)
    if (r?.ok) setQuota(r.quota)
  }, [])

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: '/asisten/chat',
        prepareSendMessagesRequest: ({ messages }) => ({
          body: {
            messages: requestMessages(messages as unknown as ChatMessageLike[]),
            ...(turn.current.choice ? { persona: turn.current.choice } : {}),
            ...(turn.current.handoff
              ? { handoff: { from: turn.current.handoff.from, summary: turn.current.handoff.summary } }
              : {}),
          },
        }),
      }),
    [],
  )

  const { messages, sendMessage, regenerate, stop, status, setMessages } = useChat({
    id: chatId,
    transport,
    onFinish: ({ isAbort, isError }) => {
      void refreshQuota()
      if (!isAbort && !isError) notifySuccess('Jawaban selesai')
    },
    onError: (error) => {
      void refreshQuota()
      const f = failureOf(error)
      if (f.code === 'quota_exhausted') return // the quota block says it in place
      showError(
        { status: 0, error: f.message },
        {
          action: 'menghubungi asisten',
          title: 'Asisten belum bisa dihubungi',
          fallback: f.message,
          retryLabel: 'Kirim lagi',
          retry: () => void regenerate(),
        },
      )
    },
  })
  const busy = status === 'submitted' || status === 'streaming'

  // Times for "Berpikir N dtk" and each step's length, measured here (the stream carries no clock).
  useEffect(() => {
    const now = Date.now()
    for (const m of messages) {
      if (m.role !== 'assistant') continue
      const t = (timings.current[m.id] ??= { sentAt: now, steps: {} })
      for (const p of m.parts) {
        if (p.type === 'text' && p.text && !t.firstTextAt) t.firstTextAt = now
        const tool = toolOf(p)
        if (!tool) continue
        const s = (t.steps[tool.id] ??= { start: now })
        if (tool.done && !s.end) s.end = now
      }
    }
  }, [messages])
  useEffect(() => {
    if (!busy) return
    const timer = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [busy])

  // Saved on the device once a turn has ended (the server keeps nothing).
  useEffect(() => {
    if (busy || messages.length === 0) return
    const plain = messages as unknown as ChatMessageLike[]
    setChats((list) => {
      const next = upsertChat(list, { id: chatId, title: titleOf(plain), updatedAt: Date.now(), messages: plain })
      store?.setItem(CHATS_KEY, JSON.stringify(next))
      return next
    })
  }, [busy, messages, chatId, store])

  const state = quota ? quotaState(quota) : 'ok'
  const closed = state === 'off' || state === 'empty' || !online
  const send = (text: string) => {
    const t = text.trim()
    if (!t || busy || closed) return
    if (voice.listening) voice.toggle()
    setDraft('')
    void sendMessage({ text: t })
  }
  const stopTurn = () => {
    const last = messages.at(-1)
    if (last?.role === 'assistant') setStopped((s) => new Set(s).add(last.id))
    void stop()
  }
  const open = (chat: SavedChat | null) => {
    if (busy) void stop()
    setChatId(chat?.id ?? newId())
    setMessages((chat?.messages ?? []) as unknown as UIMessage[])
    setHandoff(null)
    setShowHistory(false)
  }
  /** "Lanjutkan di Asisten X": a new chat with that assistant, seeded with the summary only. */
  const continueWith = (h: Handover) => {
    if (busy) void stop()
    const from = personas.find((p) => p.id === h.from)
    setChatId(newId())
    setMessages([])
    setChoice(h.to)
    setHandoff({ from: h.from, fromName: from?.name ?? 'asisten lain', summary: h.summary })
    setShowHistory(false)
  }

  if (!first.ok && first.status !== 0) {
    return (
      <Page title="Asisten POS">
        <Alert variant="danger">{first.error}</Alert>
      </Page>
    )
  }

  const history = (
    <nav aria-label="Riwayat percakapan" className="flex flex-col gap-1">
      <Button type="text" onClick={() => open(null)} className="justify-start">
        <Icon name="message-square-plus" className="size-4" aria-hidden /> Percakapan baru
      </Button>
      {chats.length === 0 && <p className="px-3 py-2 text-sm text-default-secondary">Belum ada percakapan.</p>}
      {chats.map((c, i) => {
        const label = dayLabel(c.updatedAt)
        const showLabel = i === 0 || dayLabel(chats[i - 1].updatedAt) !== label
        return (
          <div key={c.id} className="flex flex-col">
            {showLabel && <span className="px-3 pt-2 text-xs text-default-secondary">{label}</span>}
            <button
              type="button"
              onClick={() => open(c)}
              aria-current={c.id === chatId ? 'true' : undefined}
              className={`min-h-11 cursor-pointer truncate rounded-[12px] px-3 text-left text-sm hover:bg-default-secondary focus-visible:outline-2 focus-visible:outline-offset-2 ${c.id === chatId ? 'font-bold text-default-primary' : 'text-default-primary'}`}
            >
              {c.title}
            </button>
          </div>
        )
      })}
    </nav>
  )

  return (
    <Page
      title="Asisten POS"
      actions={
        <Button type="text" className="lg:hidden" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory}>
          <Icon name="message-square" className="size-4" aria-hidden /> {showHistory ? 'Tutup riwayat' : 'Riwayat'}
        </Button>
      }
    >
      <div className="flex gap-6">
        <aside className="hidden w-[200px] shrink-0 border-r border-default-primary pr-3 lg:block">{history}</aside>
        {showHistory ? (
          <div className="w-full lg:hidden">{history}</div>
        ) : (
          <section aria-label="Percakapan" className="mx-auto flex w-full max-w-[640px] min-w-0 flex-col gap-3">
            <QuotaLine quota={quota} owner={isOwner} offline={!first.ok} />
            {handoff && <HandoffBanner fromName={handoff.fromName} summary={handoff.summary} />}
            {messages.length === 0 ? (
              <EmptyChat
                suggestions={suggestionsFor((p) =>
                  p === 'reports.view' ? canReports : p === 'receivables.manage' ? canKasbon : p === 'sales.create' ? canSell : true,
                )}
                disabled={closed}
                onPick={send}
              />
            ) : (
            <ChatThread className="min-h-[25vh] md:min-h-[40vh]" scrollToBottomLabel="Ke pesan terbaru">
              <ChatMessageList
                label="Percakapan dengan Asisten POS"
                streaming={busy}
              >
                {messages.map((m, i) =>
                  m.role === 'user' ? (
                    <ChatMessage key={m.id} sender="user">
                      <ChatMessageBubble>{textOf(m)}</ChatMessageBubble>
                    </ChatMessage>
                  ) : (
                    <AssistantTurn
                      key={m.id}
                      message={m}
                      timing={timings.current[m.id]}
                      live={busy && i === messages.length - 1}
                      stopped={stopped.has(m.id)}
                      onRetry={() => void regenerate()}
                      as={recordedAs(me?.actor?.name ?? null, isOwner)}
                      onContinue={continueWith}
                    />
                  ),
                )}
                {status === 'submitted' && messages.at(-1)?.role === 'user' && (
                  <ThinkingRow seconds={null} live open={false} onToggle={null} />
                )}
              </ChatMessageList>
            </ChatThread>
            )}
            {!online && (
              <p role="status" className="text-sm text-default-secondary">
                Asisten butuh sinyal. Percakapan Anda tetap tersimpan dan bisa dilanjutkan saat sinyal kembali.
              </p>
            )}
            <PersonaPicker personas={personas} value={choice} disabled={busy} onChange={setChoice} />
            {/* On a phone the composer stays docked at the bottom of the scrolling page, above the bottom bar (Mac QA 2026-12-16 F-A3). */}
            <div data-guide="asisten-composer" className="sticky bottom-0 z-10 -mx-4 bg-default-secondary px-4 py-2 md:static md:mx-0 md:bg-transparent md:px-0 md:py-0">
            {/* The voice notice docks with the composer, so "Izin mikrofon ditolak" is seen where Bicara was pressed (F-A4). */}
            {online && voice.supported && (
              <div className="mb-2 empty:hidden">
                <VoiceBanner state={voice.state} />
              </div>
            )}
            <ChatComposer
              value={draft}
              onValueChange={setDraft}
              editorLabel="Pertanyaan untuk asisten"
              placeholder={placeholderOf(state, online, busy)}
              disabled={closed}
              onEditorKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  send(draft)
                }
              }}
              toolActions={
                voice.supported ? (
                  <ChatVoiceButton
                    label={voice.listening ? 'Berhenti mendengarkan' : 'Bicara'}
                    state={voice.listening ? 'active' : 'default'}
                    disabled={closed || busy}
                    onClick={voice.toggle}
                  />
                ) : undefined
              }
              sendActions={
                busy ? (
                  <ChatSendButton state="stop" label="Hentikan" onClick={stopTurn} />
                ) : (
                  <ChatSendButton label="Kirim" disabled={closed || !draft.trim()} onClick={() => send(draft)} />
                )
              }
            />
            </div>
            <p className="text-sm text-default-secondary">
              {voice.supported
                ? 'Atau tekan mikrofon untuk bicara. Suara diubah jadi teks oleh layanan suara di HP (di Android biasanya layanan Google), dan Tokolio tidak menyimpan suaranya. '
                : ''}
              Teks pesan dikirim ke penyedia AI Tokolio untuk dijawab. Riwayat obrolan hanya tersimpan di perangkat ini.
            </p>
            {quota && quota.enabled && !quota.writeEnabled && (
              <p className="text-sm text-default-secondary">
                Asisten hanya boleh membaca.{' '}
                {isOwner ? (
                  <Link to="/pengaturan/asisten-pos" className="font-semibold text-default-brand underline-offset-2 hover:underline">
                    Buka Pengaturan asisten
                  </Link>
                ) : (
                  'Pemilik bisa mengizinkan mencatat di Pengaturan.'
                )}
              </p>
            )}
          </section>
        )}
      </div>
    </Page>
  )
}

function placeholderOf(state: ReturnType<typeof quotaState>, online: boolean, busy: boolean): string {
  if (!online) return 'Menunggu sinyal'
  if (state === 'off') return 'Asisten belum aktif'
  if (state === 'empty') return 'Kuota habis'
  if (busy) return 'Asisten sedang bekerja'
  return 'Tanya asisten tentang toko Anda'
}

/** Sisa kuota, always above the conversation; the warning from 20 credits; the empty and off states (screens 10, 11, 17). */
function QuotaLine({ quota, owner, offline }: { quota: Quota | null; owner: boolean; offline: boolean }) {
  // Buying is the owner's (`payments.manage`); pos-api refuses anyone else whatever this screen shows.
  const canBuy = useCan('payments.manage')
  if (!quota) {
    return (
      <p className="text-sm text-default-secondary">
        {offline ? 'Sisa kuota belum bisa dimuat tanpa sinyal.' : 'Sisa kuota belum bisa dimuat.'}
      </p>
    )
  }
  const state = quotaState(quota)
  if (state === 'off')
    return <Alert variant="info">Asisten belum aktif di POS ini. Hubungi UMKMall untuk menyalakannya.</Alert>
  const fresh = `Kuota gratis ${creditsText(quota.freeCreditsMonthly)} datang lagi tanggal 1 bulan depan.`
  return (
    <div className="flex flex-col gap-2" data-guide="asisten-quota">
      <div className="flex min-h-8 items-center justify-between text-sm">
        <span className="text-default-secondary">Sisa kuota</span>
        <span className="flex items-center gap-3">
          <strong className="text-default-primary">{creditsText(quota.availableCredits)}</strong>
          {canBuy && (
            <Link to="/asisten/kuota" className="inline-flex min-h-11 items-center font-medium text-default-brand hover:underline">
              Beli kuota
            </Link>
          )}
        </span>
      </div>
      {state === 'empty' && (
        <Alert variant="danger">
          {canBuy
            ? `Kuota asisten habis. Tekan Beli kuota untuk menambahnya. ${fresh}`
            : owner
              ? `Kuota asisten habis. ${fresh}`
              : `Kuota asisten habis. Minta pemilik toko membeli kuota. ${fresh}`}
        </Alert>
      )}
      {state === 'low' && (
        <Alert variant="warning">
          {owner
            ? `Kuota tinggal ${creditsText(quota.availableCredits)}. ${fresh}`
            : `Kuota tinggal ${creditsText(quota.availableCredits)}. Beri tahu pemilik toko bila perlu tambahan.`}
        </Alert>
      )}
    </div>
  )
}

function EmptyChat({ suggestions, disabled, onPick }: { suggestions: string[]; disabled: boolean; onPick: (t: string) => void }) {
  return (
    <div className="flex flex-col items-center gap-4 py-10 text-center">
      <Dots live={false} />
      <div>
        <h2 className="text-xl font-bold text-default-primary">Mau tahu apa hari ini?</h2>
        <p className="text-sm text-default-secondary">Tanya soal jualan, stok, kasbon, atau sesi kasir.</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {suggestions.map((s) => (
          <Button key={s} type="outline" disabled={disabled} onClick={() => onPick(s)}>
            {s}
          </Button>
        ))}
      </div>
    </div>
  )
}

/** The four dots of design 73: they pulse while the assistant works and stand still otherwise. */
function Dots({ live }: { live: boolean }) {
  return (
    <span aria-hidden className="inline-grid shrink-0 grid-cols-2 gap-[5px]">
      {[0, 150, 450, 300].map((d) => (
        <i
          key={d}
          style={{ animationDelay: `${d}ms` }}
          className={`size-1.5 rounded-full bg-default-brand ${live ? 'animate-playground-thinking-dot motion-reduce:animate-none' : ''}`}
        />
      ))}
    </span>
  )
}

function ThinkingRow({
  seconds,
  live,
  open,
  onToggle,
  label,
}: {
  seconds: number | null
  live: boolean
  open: boolean
  onToggle: (() => void) | null
  label?: string
}) {
  const text = label ?? (seconds === null ? 'Berpikir' : `Berpikir ${secondsText(seconds)}`)
  return (
    <div className="flex min-h-11 items-center gap-2.5">
      <Dots live={live} />
      <span
        role={live ? 'status' : undefined}
        className={
          live
            ? 'animate-playground-shimmer bg-[linear-gradient(90deg,var(--muted-foreground)_30%,var(--foreground)_50%,var(--muted-foreground)_70%)] bg-clip-text font-semibold text-transparent motion-reduce:animate-none motion-reduce:text-default-primary'
            : 'text-sm text-default-secondary'
        }
      >
        {text}
      </span>
      {onToggle && (
        <Button type="text" iconOnly className="ml-auto" onClick={onToggle} aria-expanded={open} aria-label={open ? 'Tutup alasan' : 'Lihat alasan'}>
          {open ? <Icon name="chevron-up" className="size-4" aria-hidden /> : <Icon name="chevron-down" className="size-4" aria-hidden />}
        </Button>
      )}
    </div>
  )
}

type ToolView = { id: string; name: string; done: boolean; failed: boolean }

function toolOf(p: UIMessage['parts'][number]): ToolView | null {
  const part = p as { type: string; toolCallId?: string; toolName?: string; state?: string }
  if (!part.toolCallId) return null
  const name = part.type === 'dynamic-tool' ? (part.toolName ?? '') : part.type.startsWith('tool-') ? part.type.slice(5) : ''
  if (!name) return null
  return {
    id: part.toolCallId,
    name,
    done: part.state === 'output-available' || part.state === 'output-error',
    failed: part.state === 'output-error',
  }
}

function textOf(m: UIMessage): string {
  return m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')
}

function AssistantTurn({
  message,
  timing,
  live,
  stopped,
  onRetry,
  as,
  onContinue,
}: {
  message: UIMessage
  timing: Timing | undefined
  live: boolean
  stopped: boolean
  onRetry: () => void
  as: string
  onContinue: (h: Handover) => void
}) {
  const [open, setOpen] = useState(false)
  const text = textOf(message)
  const reasoning = message.parts
    .map((p) => (p.type === 'reasoning' ? p.text : ''))
    .join('')
    .trim()
  const steps = message.parts.map(toolOf).filter((t): t is ToolView => t !== null)
  const drafts = message.parts
    .map((p) => draftOfPart(p as { state?: string; output?: unknown }))
    .filter((d): d is Draft => d !== null)
  const parts = message.parts as { type: string; data?: unknown; state?: string; output?: unknown }[]
  const answerer = answererOf(parts)
  const creditsUsed = creditsUsedOf(parts)
  const handovers = parts.map(handoverOfPart).filter((h): h is Handover => h !== null)
  const waCards = parts.map(waMessageOfPart).filter((w): w is WaMessage => w !== null)
  const thinkingMs = timing ? (timing.firstTextAt ?? Date.now()) - timing.sentAt : null
  const thinking = live && !text
  return (
    <article aria-label={answerer?.name ?? 'Jawaban asisten'} className="flex flex-col gap-1">
      {answerer && (
        <p className="text-xs font-semibold text-default-secondary">
          {answererText(answerer)}
          {creditsUsed !== null && ` · ${creditsText(creditsUsed)} terpakai`}
        </p>
      )}
      <ThinkingRow
        seconds={thinkingMs === null ? null : thinkingMs}
        live={thinking}
        open={open}
        onToggle={reasoning ? () => setOpen((v) => !v) : null}
        label={stopped && !live ? 'Dihentikan' : undefined}
      />
      {open && reasoning && <p className="pb-1 pl-6 text-sm text-default-secondary">{reasoning}</p>}
      {steps.length > 0 && (
        <ul className="flex flex-col">
          {steps.map((s) => {
            const t = timing?.steps[s.id]
            return (
              <li key={s.id} className="flex min-h-8 items-center gap-2 text-sm animate-in fade-in slide-in-from-bottom-2 duration-200 motion-reduce:animate-none">
                {s.done ? (
                  <span aria-hidden className={`w-3.5 text-center font-bold ${s.failed ? 'text-default-error' : 'text-default-success'}`}>
                    {s.failed ? '!' : '✓'}
                  </span>
                ) : (
                  <span aria-hidden className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-default-primary border-t-[var(--primary)] motion-reduce:animate-none" />
                )}
                <span className="text-default-primary">
                  {stepLabel(s.name)}
                  {s.failed ? ' (tidak bisa dibaca)' : ''}
                </span>
                {s.done && t?.end && t.end - t.start >= 100 && (
                  <span className="ml-auto whitespace-nowrap text-xs text-default-secondary">{secondsText(t.end - t.start)}</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {text && (
        <div className="whitespace-pre-wrap text-[15px] leading-relaxed text-default-primary animate-in fade-in duration-200 motion-reduce:animate-none">
          {text}
          {live && (
            <span aria-hidden className="ml-0.5 inline-block h-[1em] w-0.5 animate-pulse bg-default-brand align-[-2px] motion-reduce:animate-none" />
          )}
        </div>
      )}
      {drafts.map((d) => (
        <DraftCard key={d.id} draft={d} as={as} />
      ))}
      {waCards.map((w, i) => (
        <WaCard key={`wa-${i}`} message={w} />
      ))}
      {handovers.map((h, i) => (
        <HandoverCard key={`ho-${i}`} handover={h} onContinue={onContinue} />
      ))}
      {stopped && !live && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-default-secondary">
            Anda menghentikan jawaban ini. Kredit terpakai sebatas bagian yang sudah dikerjakan.
          </p>
          <Button type="outline" onClick={onRetry}>
            Coba lagi
          </Button>
        </div>
      )}
      {!live && text && !stopped && <CopyButton text={text} />}
    </article>
  )
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <div className="flex justify-start">
      <Button
        type="text"
        onClick={() => {
          void navigator.clipboard
            ?.writeText(text)
            .then(() => {
              setDone(true)
              setTimeout(() => setDone(false), 2000)
            })
            .catch(() => showError(null, { action: 'menyalin jawaban', fallback: 'Peramban tidak mengizinkan menyalin.' }))
        }}
      >
        {done ? 'Tersalin' : 'Salin'}
      </Button>
    </div>
  )
}

/** G5a: what the mic is doing, in words (design 87); the bad states always offer typing instead. */
function VoiceBanner({ state }: { state: Parameters<typeof voiceBanner>[0] }) {
  const b = voiceBanner(state)
  if (!b) return null
  return (
    <p
      role="status"
      aria-live="polite"
      className={`rounded-[12px] px-3 py-2 text-sm font-semibold ${b.bad ? 'bg-weak-error text-default-error' : 'bg-weak-brand text-default-brand'}`}
    >
      {b.text}
    </p>
  )
}
