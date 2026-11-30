import type { NewExpense } from './-api'

// F7-07, a7-11: an expense recorded without signal waits on this phone and is sent when the signal is back.
// The idempotency key made for the form goes with it, so sending twice still records one expense.

export type OutboxItem = {
  key: string
  /** Who recorded it. Only that actor's session lists and sends it: a phone shared by two logins never sends one
   * actor's expense under the other's session (or store). */
  actorId: string
  body: NewExpense
  /** What the list shows, e.g. "Belanja pasar/bahan". */
  label: string
  savedAt: string
  /** pos-api refused it (not a lost signal): the owner decides, it is not sent again by itself. */
  error?: string
}

export type Store = Pick<Storage, 'getItem' | 'setItem'>
const KEY = 'pos.expense-outbox.v1'

/** The browser's storage, or nothing (private mode, server render). */
export function deviceStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

const valid = (x: unknown): x is OutboxItem =>
  !!x &&
  typeof (x as OutboxItem).key === 'string' &&
  typeof (x as OutboxItem).actorId === 'string' &&
  (x as OutboxItem).actorId !== '' &&
  typeof (x as OutboxItem).label === 'string' &&
  typeof (x as OutboxItem).body?.amount === 'number'

/** Every kept item of every actor: only for writing the list back. */
function readAll(store: Store | null): OutboxItem[] {
  try {
    const raw = JSON.parse(store?.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(raw) ? raw.filter(valid) : []
  } catch {
    return []
  }
}

/** The items `actorId` recorded, oldest first; none for a blank actor (signed out). */
export function readOutbox(store: Store | null, actorId: string): OutboxItem[] {
  return actorId ? readAll(store).filter((i) => i.actorId === actorId) : []
}

function write(store: Store | null, items: OutboxItem[]): boolean {
  try {
    store?.setItem(KEY, JSON.stringify(items))
    return !!store
  } catch {
    return false
  }
}

/** Keeps one item per key; false when the phone cannot keep it (no storage). */
export function addToOutbox(store: Store | null, item: OutboxItem): boolean {
  if (!item.actorId) return false
  return write(store, [...readAll(store).filter((i) => i.key !== item.key), item])
}

export function removeFromOutbox(store: Store | null, actorId: string, key: string) {
  write(
    store,
    readAll(store).filter((i) => !(i.key === key && i.actorId === actorId)),
  )
}

/** The answer of one send: sent, refused by pos-api (kept with its message), or no signal (stop for now). */
export type SendResult = { ok: true } | { ok: false; status: number; error: string }

/**
 * Sends the waiting items oldest first, one at a time. A sent item leaves the list; a refused one stays with
 * its message and is skipped next time; the first lost signal stops the run (the rest wait too).
 */
export async function flushOutbox(store: Store | null, actorId: string, send: (item: OutboxItem) => Promise<SendResult>) {
  let sent = 0
  for (const item of readOutbox(store, actorId)) {
    if (item.error) continue
    const r = await send(item).catch((): SendResult => ({ ok: false, status: 0, error: '' }))
    if (r.ok) {
      removeFromOutbox(store, actorId, item.key)
      sent++
      continue
    }
    if (r.status === 0) break
    write(
      store,
      readAll(store).map((i) => (i.key === item.key && i.actorId === actorId ? { ...i, error: r.error } : i)),
    )
  }
  return { sent, left: readOutbox(store, actorId) }
}

/** Gives a refused item another chance (after the owner fixed what was wrong, e.g. opened a shift). */
export function clearError(store: Store | null, actorId: string, key: string) {
  write(
    store,
    readAll(store).map((i) => (i.key === key && i.actorId === actorId ? { ...i, error: undefined } : i)),
  )
}
