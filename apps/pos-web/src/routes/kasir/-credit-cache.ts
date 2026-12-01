import type { CreditLimitRefusal, MemberCredit } from './-api'

// co-02: without signal the till cannot ask pos-api how much a customer owes. It keeps the last answer it got for
// each customer on this device and checks a new kasbon against it, plus the kasbon already waiting in the queue.
// The owner's PIN is never kept: an approval is asked again when the sale is sent.

type Store = Pick<Storage, 'getItem' | 'setItem'>
const KEY = 'pos.member-credit.v1'
const MAX_KEPT = 1000

type KeptRow = MemberCredit & { at?: string }
type Kept = Record<string, KeptRow>

const isCredit = (x: unknown): x is MemberCredit =>
  !!x &&
  typeof (x as MemberCredit).owed === 'number' &&
  typeof (x as MemberCredit).overdueDays === 'number' &&
  typeof (x as MemberCredit).defaultDueDays === 'number' &&
  ((x as MemberCredit).creditLimit === null || typeof (x as MemberCredit).creditLimit === 'number')

function readKept(store: Store | null): Kept {
  try {
    const raw = JSON.parse(store?.getItem(KEY) ?? '{}') as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => isCredit(v))) as Kept
  } catch {
    return {}
  }
}

export function keepCredits(store: Store | null, entries: { id: string; credit: MemberCredit }[], now = new Date()) {
  try {
    const kept = readKept(store)
    for (const e of entries) {
      delete kept[e.id]
      kept[e.id] = { ...e.credit, at: now.toISOString() }
    }
    const ids = Object.keys(kept)
    for (const id of ids.slice(0, Math.max(ids.length - MAX_KEPT, 0))) delete kept[id]
    store?.setItem(KEY, JSON.stringify(kept))
  } catch {
    // a full or blocked storage only means no offline check
  }
}

export const keepCredit = (store: Store | null, memberId: string, credit: MemberCredit, now = new Date()) =>
  keepCredits(store, [{ id: memberId, credit }], now)

export function keptCredit(store: Store | null, memberId: string): (MemberCredit & { at: string | null }) | null {
  const row = readKept(store)[memberId]
  if (!row) return null
  const { at, ...credit } = row
  return { ...credit, at: typeof at === 'string' ? at : null }
}

/** What the customer already waits to owe on this device: the unpaid part of every queued kasbon of theirs. */
export const queuedKasbonOf = (queue: { amount: number; body: { memberId?: string; paid?: number } }[], memberId: string) =>
  queue
    .filter((i) => i.body.memberId === memberId)
    .reduce((sum, i) => sum + Math.max(i.amount - (i.body.paid ?? 0), 0), 0)

/** The "Melewati batas utang" figures for a new kasbon, or null when it fits (or the customer has no limit). */
export function localLimitRefusal(credit: MemberCredit, queued: number, kasbon: number): CreditLimitRefusal | null {
  if (credit.creditLimit === null) return null
  const owed = credit.owed + queued
  if (owed + kasbon <= credit.creditLimit) return null
  return { limit: credit.creditLimit, owed, amount: kasbon, maxAllowed: Math.max(credit.creditLimit - owed, 0) }
}

/** The "as of" line for a balance read from this phone: "Saldo dari HP, terakhir diperbarui 1 Des, 11.30". */
export function asOfText(at: string | undefined): string {
  const t = at ? new Date(at) : null
  if (!t || Number.isNaN(t.getTime())) return 'Saldo dari HP, belum tahu kapan terakhir diperbarui.'
  const when = t.toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  return `Saldo dari HP, terakhir diperbarui ${when}.`
}
