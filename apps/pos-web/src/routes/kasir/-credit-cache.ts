import type { CreditLimitRefusal, MemberCredit } from './-api'

// co-02: without signal the till cannot ask pos-api how much a customer owes. It keeps the last answer it got for
// each customer on this device and checks a new kasbon against it, plus the kasbon already waiting in the queue.
// The owner's PIN is never kept: an approval is asked again when the sale is sent.

type Store = Pick<Storage, 'getItem' | 'setItem'>
const KEY = 'pos.member-credit.v1'
const MAX_KEPT = 200

type Kept = Record<string, MemberCredit>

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

export function keepCredit(store: Store | null, memberId: string, credit: MemberCredit) {
  try {
    const kept = readKept(store)
    delete kept[memberId]
    const next = { ...kept, [memberId]: credit }
    const ids = Object.keys(next)
    for (const id of ids.slice(0, Math.max(ids.length - MAX_KEPT, 0))) delete next[id]
    store?.setItem(KEY, JSON.stringify(next))
  } catch {
    // a full or blocked storage only means no offline check
  }
}

export const keptCredit = (store: Store | null, memberId: string): MemberCredit | null => readKept(store)[memberId] ?? null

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
