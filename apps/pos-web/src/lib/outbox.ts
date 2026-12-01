// A small on-device outbox: records made without signal wait in localStorage and are sent later, oldest first.
// Locked to the signed-in actor (a phone shared by two logins never sends one actor's record under another's
// session), one record per idempotency key, and a refusal from pos-api is kept with its message instead of retried.
// The expense outbox (`routes/pengeluaran/-outbox.ts`) is the same pattern with its own storage; the sale outbox
// (`routes/kasir/-sale-outbox.ts`) is built on this one.

export type OutboxRecord = {
  /** The Idempotency-Key made for the record: sending twice still records once. */
  key: string
  /** Who made it. Only that actor's session lists and sends it. */
  actorId: string
  savedAt: string
  /** pos-api refused it (not a lost signal): the owner decides, it is not sent again by itself. */
  error?: string
  /** What pos-api said besides the words, kept with a refusal so the owner can be offered a way out (co-03). */
  refusal?: { code?: string; limit?: number; owed?: number; amount?: number; maxAllowed?: number }
}

export type Store = Pick<Storage, 'getItem' | 'setItem'>

/** The browser's storage, or nothing (private mode, server render). */
export function deviceStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** This tab's storage (gone when the tab closes), or nothing. */
export function tabStore(): (Store & Pick<Storage, 'removeItem'>) | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

/** The answer of one send: sent, refused by pos-api (kept with its message), or no signal (stop for now). */
export type SendResult =
  | { ok: true }
  | { ok: false; status: number; error: string; refusal?: OutboxRecord['refusal'] }

export function createOutbox<T extends OutboxRecord>(storageKey: string, isValid: (x: unknown) => x is T) {
  const keep = (x: unknown): x is T =>
    isValid(x) && typeof x.key === 'string' && typeof x.actorId === 'string' && x.actorId !== ''

  /** Every kept record of every actor: only for writing the list back. */
  function readAll(store: Store | null): T[] {
    try {
      const raw = JSON.parse(store?.getItem(storageKey) ?? '[]') as unknown
      return Array.isArray(raw) ? raw.filter(keep) : []
    } catch {
      return []
    }
  }
  function write(store: Store | null, items: T[]): boolean {
    try {
      store?.setItem(storageKey, JSON.stringify(items))
      return !!store
    } catch {
      return false
    }
  }
  /** The records `actorId` made, oldest first; none for a blank actor (signed out). */
  const read = (store: Store | null, actorId: string): T[] => (actorId ? readAll(store).filter((i) => i.actorId === actorId) : [])

  /** Keeps one record per key; false when the phone cannot keep it (no storage). */
  const add = (store: Store | null, item: T): boolean =>
    !!item.actorId && write(store, [...readAll(store).filter((i) => i.key !== item.key), item])

  const remove = (store: Store | null, actorId: string, key: string) =>
    void write(
      store,
      readAll(store).filter((i) => !(i.key === key && i.actorId === actorId)),
    )

  /** Gives a refused record another chance (after the owner fixed what was wrong, e.g. opened a shift). */
  const clearError = (store: Store | null, actorId: string, key: string) =>
    void write(
      store,
      readAll(store).map((i) => (i.key === key && i.actorId === actorId ? { ...i, error: undefined, refusal: undefined } : i)),
    )

  /**
   * Sends the waiting records oldest first, one at a time. A sent one leaves the list; a refused one stays with its
   * message and is skipped next time; the first lost signal stops the run (the rest wait too).
   */
  async function flush(store: Store | null, actorId: string, send: (item: T) => Promise<SendResult>) {
    let sent = 0
    for (const item of read(store, actorId)) {
      if (item.error) continue
      const r = await send(item).catch((): SendResult => ({ ok: false, status: 0, error: '' }))
      if (r.ok) {
        remove(store, actorId, item.key)
        sent++
        continue
      }
      if (r.status === 0) break
      write(
        store,
        readAll(store).map((i) => (i.key === item.key && i.actorId === actorId ? { ...i, error: r.error, refusal: r.refusal } : i)),
      )
    }
    return { sent, left: read(store, actorId) }
  }

  return { read, add, remove, clearError, flush }
}
