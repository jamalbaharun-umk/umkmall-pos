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
  Icon,
} from '@umkmall/ui/primitives'
import { DefaultChatTransport, type UIMessage } from 'ai'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { Page, PageError, PageLoading } from '@/components/page'
import { useActorId, useCan, useIsOwner } from '@/components/shell'
import { notifySuccess, showError } from '@/lib/feedback'
import { scopedStore } from '@/lib/scoped-store'
import { cancelDraft, loadDraft, loadQuota, saveDraft, type DraftResult, type QuotaResult } from './-api'
import {
  CHATS_KEY,
  creditsText,
  dayLabel,
  DRAFT_PLACES,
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
  loader: () => loadQuota(),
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
  const first = Route.useLoaderData() as QuotaResult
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
  const [stopped, setStopped] = useState<Set<string>>(new Set())
  const timings = useRef<Record<string, Timing>>({})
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
          body: { messages: requestMessages(messages as unknown as ChatMessageLike[]) },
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
            {messages.length === 0 ? (
              <EmptyChat
                suggestions={suggestionsFor((p) =>
                  p === 'reports.view' ? canReports : p === 'receivables.manage' ? canKasbon : p === 'sales.create' ? canSell : true,
                )}
                disabled={closed}
                onPick={send}
              />
            ) : (
            <ChatThread className="min-h-[40vh]" scrollToBottomLabel="Ke pesan terbaru">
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
            <div data-guide="asisten-composer">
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
              sendActions={
                busy ? (
                  <ChatSendButton state="stop" label="Hentikan" onClick={stopTurn} />
                ) : (
                  <ChatSendButton label="Kirim" disabled={closed || !draft.trim()} onClick={() => send(draft)} />
                )
              }
            />
            </div>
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
}: {
  message: UIMessage
  timing: Timing | undefined
  live: boolean
  stopped: boolean
  onRetry: () => void
  as: string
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
  const thinkingMs = timing ? (timing.firstTextAt ?? Date.now()) - timing.sentAt : null
  const thinking = live && !text
  return (
    <article aria-label="Jawaban asisten" className="flex flex-col gap-1">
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

const STATUS_TEXT: Partial<Record<Draft['status'], string>> = {
  saved: 'Tersimpan',
  cancelled: 'Dibatalkan',
  failed: 'Ditolak POS',
}

/**
 * Design 73 screens 5 and 5b: the card the assistant prepared. Only Simpan saves it, with the asker's own session; Batal
 * closes it for good. A card opened again from history asks the POS for its status first.
 */
function DraftCard({ draft, as }: { draft: Draft; as: string }) {
  const [d, setD] = useState(draft)
  const [busy, setBusy] = useState<'save' | 'cancel' | null>(null)
  useEffect(() => {
    if (draft.status !== 'pending') return
    let live = true
    void loadDraft({ data: { id: draft.id } })
      .then((r) => {
        if (live && r.ok) setD(r.draft)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [draft.id, draft.status])

  const act = async (kind: 'save' | 'cancel') => {
    setBusy(kind)
    let r: DraftResult
    try {
      r = await (kind === 'save' ? saveDraft : cancelDraft)({ data: { id: d.id } })
    } catch {
      r = { ok: false, status: 0, code: null, message: 'Tidak bisa terhubung. Periksa koneksi lalu coba lagi.' }
    }
    setBusy(null)
    if (r.ok) {
      setD(r.draft)
      if (r.draft.status === 'saved') notifySuccess('Tersimpan')
      return
    }
    if (r.code === 'draft_refused' || r.code === 'draft_failed') setD({ ...d, status: 'failed', message: r.message })
    if (r.code === 'draft_cancelled') setD({ ...d, status: 'cancelled' })
    showError(
      { status: r.status, error: r.message },
      {
        action: kind === 'save' ? 'menyimpan draf' : 'membatalkan draf',
        title: kind === 'save' ? 'Draf belum tersimpan' : 'Draf belum dibatalkan',
        fallback: r.message,
        ...(r.code === 'draft_retry' && { retryLabel: 'Simpan lagi', retry: () => void act('save') }),
      },
    )
  }

  const place = DRAFT_PLACES[d.tool]
  const closed = d.status === 'saved' || d.status === 'cancelled' || d.status === 'failed'
  return (
    <section
      aria-label={d.title}
      className="flex flex-col gap-3 rounded-[12px] border border-default-primary bg-default-primary p-4 animate-in fade-in slide-in-from-bottom-2 duration-200 motion-reduce:animate-none"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-default-primary">{d.title}</h3>
        {STATUS_TEXT[d.status] && (
          <span
            className={`whitespace-nowrap text-sm font-semibold ${d.status === 'saved' ? 'text-default-success' : d.status === 'failed' ? 'text-default-error' : 'text-default-secondary'}`}
          >
            {STATUS_TEXT[d.status]}
          </span>
        )}
      </div>
      <dl className="flex flex-col">
        {[...d.rows, { label: 'Dicatat sebagai', value: as }].map((r) => (
          <div key={r.label} className="flex min-h-8 items-start justify-between gap-4 border-b border-default-primary py-1.5 text-sm last:border-b-0">
            <dt className="text-default-secondary">{r.label}</dt>
            <dd className="text-right font-medium text-default-primary [overflow-wrap:anywhere]">{r.value}</dd>
          </div>
        ))}
      </dl>
      {d.status === 'failed' && d.message && <Alert variant="danger">{d.message}</Alert>}
      {!closed ? (
        <>
          <p className="text-sm text-default-secondary">Belum ada yang tersimpan sampai Anda menekan Simpan.</p>
          <ActionRow>
            <Button type="outline" color="light" width="auto" disabled={busy !== null} onClick={() => void act('cancel')}>
              Batal
            </Button>
            <Button width="auto" isLoading={busy === 'save'} disabled={busy !== null} onClick={() => void act('save')}>
              Simpan
            </Button>
          </ActionRow>
        </>
      ) : (
        d.status === 'saved' &&
        place && (
          <div>
            <Button asChild type="outline" width="auto">
              <Link to={place.to}>{place.label}</Link>
            </Button>
          </div>
        )
      )}
    </section>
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
