import { isSafeText, type ErrorDescription } from '../../lib/describe-error'
import type { ResumeDecision } from './-online'

// The ONE place that decides what the register remembers about sales that are not finished (UMK-1991): the
// Idempotency-Key of the next POST /sales, the sale written under it, and every sale that still waits for its payment.
// Pure: no React, no storage, no clock, no random (a new key is handed in as `fresh`). The screens only dispatch the
// events below and read the state; `-pending-store.ts` keeps it per tab and is the only reader and writer of its
// storage record.
//
// Two rules carry the money:
//   1. THE KEY CHANGES ONLY WHEN THE SALE UNDER IT IS KNOWN TO BE OVER, or the order visibly moved on from a sale
//      that no customer can pay. A lost answer, a typed amount, a cart edit, "Hapus semua" or a reload never change
//      it, so a sale that was written without this screen knowing is answered again (same order) or refused with 422
//      (another order), never written twice.
//   2. A TRACKED SALE LEAVES THE LIST ONLY ON ITS OWN ANSWER (pos-api said it ended, or its waiting screen was
//      closed after its end). Nothing that happens to another sale or to the cart removes it.
//
// "Own" is not stored: a sale is the cart's own while it was written under the current key. When the key moves on,
// the sale stays tracked and stops being the cart's.
//
// Transition table (state: key K, held H, sales S; "new order" = fresh key, no held, no doubt flags; S is kept):
//
//   event                         | condition                                  | change
//   ------------------------------|--------------------------------------------|------------------------------------------
//   sale_sending(method, bank)    | own sale has a pay code shown, or recorded  | none (sendPlan answers `blocked`)
//                                 | H online, another method or another bank    | new order (H's sale stays tracked)
//                                 | every request that goes out                 | sending = true, STORED before it is sent
//   sale_paid(k)                  | k = K                                       | drop sales under k; new order; `completed`
//                                 |                                             |   = { seq + 1, clearCart = !edited, seen = false }
//                                 | k is not K (the order moved on)              | drop sales under k only; `completed` is
//                                 |                                             |   untouched (callers read `paidBy`, never it)
//   completed_seen                | a completed answer is not yet seen          | seen = true (the register that showed it)
//   sale_awaiting(k, id)          |                                             | track id under k, code shown, open
//                                 | answer unreadable                           | ... as `unchecked` (asked again)
//   sale_held(k, id) [503+saleId] | online                                      | track id under k as `held`; H = it
//                                 | cash/EDC                                    | H = it (the job completes it; not listed)
//   sale_cancelled(k, id)         | [409 with a sale id, or the 422 bank       | drop id; k = K: new order
//                                 |  refusal of UMK-2037: 422 with a sale id]   |
//   sale_mismatch(k) [422, no id] | k = K                                       | recorded = true (K kept until acked)
//   sale_unanswered(k) [0, 5xx]   | k = K                                       | unanswered = true (K kept)
//   sale_refused(k) [other 4xx]   | k = K                                       | sending = false (this request wrote nothing)
//   (every answer for K ends `sending`; "in doubt" = sending or unanswered: a sale may exist under K.
//    NO answer but the end of K's sale (paid, cancelled) clears `recorded`: a late 503 or bill after the order was
//    cleared, edited or reopened does not reopen sending under K.)
//   cart_edited                   | H online, its code never shown              | new order (sale stays tracked)
//                                 | in doubt, or H cash/EDC                     | recorded = true (K kept until acked)
//                                 | own tracked sale                            | edited = true (its end no longer clears the cart)
//                                 | else                                        | none: K kept
//   order_cleared (Hapus semua)   | own tracked sale, or H online               | new order (sale stays tracked)
//                                 | H cash/EDC, or in doubt                     | recorded = true (K kept until acked)
//                                 | else                                        | none: K kept
//   (recorded: NOTHING is sent under K any more; only recorded_acked, or the end of K's sale, starts a new order.
//    So the next customer's identical order can never be answered with the lost sale.)
//   recorded_acked                | a request of this page load is still out    | none (its answer comes first)
//                                 | else                                        | new order
//   sale_picked(id) (Menunggu)    | tracked                                     | open, code shown; its key (own) is kept
//                                 | not tracked                                 | track id without a key (never own)
//   sale_finished(id)             | own                                         | drop id; new order
//                                 | not own                                     | drop id only
//   resume_answered(id, wait)     |                                             | open, code shown
//   resume_answered(id, retry)    | [503, 403, 429, offline, timeout]           | `unreachable`: asked again, never dropped
//   resume_answered(held id, wait | a `held` sale the order moved on from is    | none: it stays `held` (no code was shown, so
//     / retry)                    |   asked in the background                   |   none is shown now), until it ends
//   resume_answered(id, completed | own                                         | drop id; new order
//     / ended / forget[404, a 4xx | not own                                     | drop id only
//     that can never answer])   |                                             |
//   resume_answered(unknown id)   |                                             | none (a late answer changes nothing)
//   set_aside (Lanjut tunai saja) | a sale still needs its check                | aside = true; cleared when none needs one
//   reload / the register opens   | `rehydrate`: validated; every sale becomes `unchecked`; in doubt => recorded = true
//                                 |   (also a held cash/EDC sale); `completed` is dropped on a reload, kept on a reopen
//                                 | nothing may exist under the stored key      | FRESH key (no doubt, no held, no tracked sale)
//                                 |   (clean state)                             |   so the next sale never meets an old one

export type TrackedPhase =
  /** Written in this page load, its charge got no answer (503 with a sale id): no pay code was shown, nothing to poll. */
  | 'held'
  /** Must be asked from pos-api (after a reload, or an answer that could not be read). */
  | 'unchecked'
  /** Asked, no usable answer (503, offline, timeout): asked again. */
  | 'unreachable'
  /** pos-api said it still waits: it is on a waiting screen (or queued for it). */
  | 'open'

export type Tracked = {
  id: string
  /** The Idempotency-Key it was written under; null for a sale picked from "Menunggu" (another order or tablet). */
  key: string | null
  /** A QR or VA of it was shown, or may have been: a customer can still pay it. */
  shown: boolean
  phase: TrackedPhase
}

/** `bank`: the bank of a virtual account sale (UMK-2037); null when the method needs none. Part of the body the key is bound to. */
export type Held = { saleId: string; methodId: string; online: boolean; bank: string | null }

/**
 * The sale of a paid answer, for the receipt (never stored). `receiptNumber`, `amount` and `method` are set for a sale
 * found paid after the till was away (UMK-2058): what the dialog shows then.
 */
export type PaidSaleInfo = {
  id: string
  change: number | null
  receivableRest: number | null
  receiptNumber?: number | null
  amount?: number
  method?: string
  /** Cash only: what the customer handed over (design 57: shown with the change). */
  received?: number
}

/**
 * The last paid answer of the key the cart is for (UMK-2048). It is in the state, not in the screen that sent the
 * request: that screen may be gone (the cashier left and came back) and the cart on the new one must still finish.
 * Never stored. `seq` grows with every one, so a screen acts on the ones that came after it opened.
 */
/** `seen`: a register already showed it (receipt, cleared cart). One that opens later shows an unseen one (UMK-2053). */
export type Completed = { seq: number; clearCart: boolean; sale: PaidSaleInfo | null; seen: boolean }

export type PendingState = {
  /** The Idempotency-Key of the next POST /sales. */
  key: string
  /** The sale written under `key` whose charge got no answer (503 with a sale id). */
  held: Held | null
  /** A request under `key` went out and its answer is not here yet (stored BEFORE the request: a reload finds it). */
  sending: boolean
  /**
   * The key of the request that is out in THIS page load (never stored; kept when the register is left and opened
   * again). Its answer will still arrive here, so the cashier is not asked to decide before it does.
   */
  out: string | null
  /** A request under `key` got no answer at all: a sale may exist under it. */
  unanswered: boolean
  /**
   * A sale exists (or may exist) under `key` and the order is no longer surely the one that made it: pos-api refused
   * the key for another body, or the order was cleared, edited or reloaded while in doubt. Nothing is sent until the
   * cashier checked Riwayat and says so.
   */
  recorded: boolean
  /** The cart was changed after its own sale was written: that sale's end no longer clears the cart. */
  edited: boolean
  /** The last paid answer for the cart's own key (see `Completed`). */
  completed: Completed | null
  /** Online sales that are not finished, in the order they were first seen. */
  sales: Tracked[]
  /** The sale on the waiting screen. */
  showing: string | null
  /** "Lanjut tunai saja": the gate is put aside while the check keeps asking. */
  aside: boolean
}

export type PendingEvent =
  | { type: 'sale_sending'; methodId: string; bank?: string | null }
  | { type: 'sale_paid'; key: string; sale?: PaidSaleInfo }
  | { type: 'completed_seen' }
  | { type: 'sale_awaiting'; key: string; saleId: string; readable: boolean }
  | { type: 'sale_held'; key: string; saleId: string; methodId: string; online: boolean; bank?: string | null }
  | { type: 'sale_cancelled'; key: string; saleId: string }
  | { type: 'sale_mismatch'; key: string }
  | { type: 'sale_unanswered'; key: string }
  | { type: 'sale_refused'; key: string }
  | { type: 'cart_edited' }
  | { type: 'order_cleared' }
  | { type: 'recorded_acked' }
  | { type: 'sale_picked'; saleId: string }
  | { type: 'sale_finished'; saleId: string }
  | { type: 'resume_answered'; saleId: string; result: ResumeDecision['do'] }
  | { type: 'set_aside' }

export const initialState = (fresh: string): PendingState => ({
  key: fresh,
  held: null,
  sending: false,
  out: null,
  unanswered: false,
  recorded: false,
  edited: false,
  completed: null,
  sales: [],
  showing: null,
  aside: false,
})

// ---- Reading the state ----

const find = (s: PendingState, id: string) => s.sales.find((t) => t.id === id)

/** The tracked sale written under the current key (the order in the cart made it), if any. */
export const ownSale = (s: PendingState): Tracked | undefined => s.sales.find((t) => t.key === s.key)
export const isOwn = (s: PendingState, saleId: string): boolean => find(s, saleId)?.key === s.key
export const isTracked = (s: PendingState, saleId: string): boolean => !!find(s, saleId)

const needsCheck = (t: Tracked) => t.phase === 'unchecked' || t.phase === 'unreachable'
/** A request under the key may have written a sale this screen never saw. */
export const inDoubt = (s: PendingState): boolean => s.sending || s.unanswered
/** A cash or EDC sale written under the key that the job will complete: it exists, whatever happens to the order. */
const heldOffline = (s: PendingState): boolean => s.held !== null && !s.held.online
/**
 * A request under the current key went out in this page load and has not answered yet. "Sudah saya cek" waits while
 * it is (`canAck`): its answer comes first.
 */
export const requestOut = (s: PendingState): boolean => s.out !== null && s.out === s.key
export const canAck = (s: PendingState): boolean => s.recorded && s.out !== s.key
/** A sale written but never charged that the order moved on from: asked in the background, never gating, never shown. */
const leftBehind = (s: PendingState, t: Tracked) => t.phase === 'held' && t.key !== s.key
/** The sales pos-api must be asked about, in order. */
export const toCheck = (s: PendingState): string[] => s.sales.filter((t) => needsCheck(t) || leftBehind(s, t)).map((t) => t.id)
/** While a remembered sale is unchecked no new online sale starts (its code may still be payable); cash never waits. */
export const onlineBlocked = (s: PendingState): boolean => s.sales.some(needsCheck)
/** The blocking "Memeriksa pembayaran sebelumnya" dialog: shown until every check answered, or it was put aside. */
export function gateOf(s: PendingState): 'none' | 'checking' | 'unreachable' {
  if (s.aside || !s.sales.some(needsCheck)) return 'none'
  return s.sales.some((t) => t.phase === 'unreachable') ? 'unreachable' : 'checking'
}
/** The bank of a held online sale of this method: the repeat of its request must send the same body, so it is offered again. */
export const heldBank = (s: PendingState, methodId: string): string =>
  s.held?.online && s.held.methodId === methodId ? (s.held.bank ?? '') : ''
/** An online sale written but never charged still holds its stock until the job closes it. */
export const holdsStock = (s: PendingState): boolean => s.sales.some((t) => t.phase === 'held')

export type SendPlan = { key: string } | { blocked: 'own_sale_open'; saleId: string } | { blocked: 'recorded' } | { blocked: 'request_out' }

/**
 * The key of a sale request, read when the request is sent (never kept in a closure). Refused while the order's own
 * sale has a pay code a customer may still pay: a second sale of the same order could then be paid twice.
 */
export function sendPlan(s: PendingState): SendPlan {
  const own = ownSale(s)
  if (own?.shown) return { blocked: 'own_sale_open', saleId: own.id }
  // A sale may exist under the key and this order may be another customer's: sending it could answer the old sale.
  if (s.recorded) return { blocked: 'recorded' }
  return { key: s.key }
}

/** What a sale request does to the state and which key it sends: both a pure function of the state. */
export function planSend(s: PendingState, methodId: string, fresh: string, bank: string | null = null): { state: PendingState; plan: SendPlan } {
  // A request under this key of this page load is still out (the cashier left the register and came back): its
  // answer comes first, so no second one goes out under the same key.
  if (requestOut(s)) return { state: s, plan: { blocked: 'request_out' } }
  const state = reduce(s, { type: 'sale_sending', methodId, bank }, fresh)
  return { state, plan: sendPlan(state) }
}

export type OrderNotice = 'own_sale_open' | 'recorded' | 'held_same' | null

/** What the pay dialog must tell the cashier before another request is sent. */
export function orderNotice(s: PendingState): OrderNotice {
  if (ownSale(s)?.shown) return 'own_sale_open'
  if (s.recorded) return 'recorded'
  if (s.held && !s.held.online) return 'held_same'
  return null
}

/** The sale request got no answer (offline, or the browser gave up): it may still be running at the server. */
export const NO_ANSWER_TEXT =
  'Tidak bisa terhubung. Coba lagi: penjualan tidak akan tercatat dua kali. Bila tetap gagal, tutup halaman kasir lalu buka lagi, dan cek Riwayat sebelum membuat penjualan lagi.'
export const OWN_SALE_OPEN_TEXT =
  'Pesanan ini sudah punya penjualan yang masih menunggu pembayaran. Buka dari Menunggu untuk menyelesaikan atau membatalkannya. Untuk pelanggan lain, tekan Hapus semua lalu buat pesanan baru.'
export const HELD_SAME_TEXT =
  'Penjualan ini sudah tersimpan, tetapi pembayarannya belum tercatat. Tekan tombol bayar lagi dengan cara bayar dan jumlah yang sama: penjualan tidak akan tercatat dua kali.'
export const REQUEST_OUT_TEXT =
  'Permintaan pembayaran sebelumnya masih menunggu jawaban dari server. Tunggu sebentar: hasilnya akan muncul di sini.'
/** Shown beside "Sudah saya cek" while it waits for the request of this page load (`canAck`). */
export const WAITING_ANSWER_HINT = 'Menunggu jawaban permintaan sebelumnya'
export const RECORDED_TEXT =
  'Penjualan sebelumnya mungkin sudah tercatat. Cek Riwayat (dan Menunggu) dulu. Bila sudah tercatat, jangan dibuat ulang. Setelah Anda cek, tekan "Sudah saya cek: buat penjualan baru" untuk melanjutkan.'
export const NOT_STORED_TEXT =
  'Peramban ini tidak bisa menyimpan catatan kasir (mode privat atau penyimpanan penuh). Jangan memuat ulang atau menutup halaman selagi pembayaran berjalan. Bila terlanjur, cek Riwayat dulu sebelum membuat penjualan lagi.'
export const HELD_STOCK_HINT =
  'Stok mungkin masih ditahan penjualan online yang belum tertagih. Batalkan penjualan itu dari Menunggu, lalu coba lagi.'

/** pos-api's 422 for a known Idempotency-Key with another body (`sales.service.ts`, `replay`). It carries no code. */
export const KEY_REUSED_TEXT = 'Permintaan berbeda dengan transaksi sebelumnya'

/** The error dialog of that 422: the first sale exists (or may), so the cashier is sent to check before ringing again. */
export function recordedDescription(serverText: string | undefined): ErrorDescription {
  const other = isSafeText(serverText) && serverText !== KEY_REUSED_TEXT && serverText.length <= 160 ? `${serverText.trim().replace(/\.$/, '')}. ` : ''
  return {
    what: `${other}Permintaan ini berbeda dengan yang sudah terkirim dari kasir ini. Penjualan sebelumnya mungkin sudah tercatat.`,
    todo: 'Cek Riwayat dulu. Bila penjualan itu sudah tercatat, jangan dibuat lagi. Untuk pesanan lain, tekan "Buat penjualan baru" di layar pembayaran.',
    code: 'SALE_MAY_EXIST',
    primary: 'none',
  }
}

/** The check of a remembered sale answered that it is not this account's sale, or is gone: said once, then forgotten. */
export const FORGOTTEN_NOTICE: ErrorDescription = {
  what: 'Penjualan yang diingat layar ini tidak bisa dibuka dengan akun Anda, atau sudah tidak ada.',
  todo: 'Bila itu penjualan kasir lain, minta kasir tersebut memeriksanya. Cek Menunggu dan Riwayat untuk memastikan.',
  code: 'SALE_NOT_FOUND',
  primary: 'none',
}

// ---- The answer of POST /sales as an event ----

export type SaleAnswer =
  | { ok: true; awaiting: false }
  /** `readable`: the answer carried a payment this screen could read (it goes straight to the waiting screen). */
  | { ok: true; awaiting: true; saleId: string; readable: boolean }
  | { ok: false; status: number; saleId?: string; error?: string }
// A 422 that carries a `saleId` is pos-api's bank refusal after the sale was written (UMK-2037): the sale is cancelled.

/** Pure: which event an answer of POST /sales is, for the request that was sent (its key, method and kind). */
export function saleAnswerEvent(
  s: PendingState,
  sent: { key: string; methodId: string; online: boolean; bank?: string | null },
  a: SaleAnswer,
): PendingEvent {
  const { key } = sent
  if (a.ok) return a.awaiting ? { type: 'sale_awaiting', key, saleId: a.saleId, readable: a.readable } : { type: 'sale_paid', key }
  if ((a.status === 409 || a.status === 422) && a.saleId) return { type: 'sale_cancelled', key, saleId: a.saleId }
  if (a.status === 503 && a.saleId) return { type: 'sale_held', key, saleId: a.saleId, methodId: sent.methodId, online: sent.online, bank: sent.bank ?? null }
  // Another body under a known key; also any 422 while a sale may exist under the key (the text is pos-api's, not a contract).
  if (a.status === 422 && (a.error === KEY_REUSED_TEXT || (s.key === key && (s.unanswered || s.held !== null))))
    return { type: 'sale_mismatch', key }
  if (a.status === 0 || a.status >= 500) return { type: 'sale_unanswered', key }
  return { type: 'sale_refused', key }
}

// ---- What the register does besides the state change ----

/**
 * The paid answer a `sale_paid` dispatch produced, or null when it produced none (the key was not the cart's: the
 * order moved on while the request was out). `state.completed` alone is not that: it may be an older sale's.
 */
export function paidBy(before: PendingState, after: PendingState): Completed | null {
  return after.completed && after.completed.seq > (before.completed?.seq ?? 0) ? after.completed : null
}

/** A completed answer no register has shown yet (a screen that opens later shows it). */
export const unseenCompletion = (s: PendingState): Completed | null => (s.completed && !s.completed.seen ? s.completed : null)

export type FinishInfo = { kind: 'paid' } | { kind: 'closed'; again: boolean }

/**
 * What the register does when a waiting screen ends, read BEFORE `sale_finished` is dispatched. Only the cart's own
 * sale touches the cart: a paid one clears it, one that expired or failed reopens the payment dialog.
 */
export function finishPlan(s: PendingState, saleId: string, r: FinishInfo): { clearCart: boolean; openPay: boolean } {
  if (!isOwn(s, saleId)) return { clearCart: false, openPay: false }
  // a cart changed by hand since the sale was written is no longer that sale's order
  return r.kind === 'paid' ? { clearCart: !s.edited, openPay: false } : { clearCart: false, openPay: r.again }
}

/**
 * What the register does with an answer of the resume check, read BEFORE `resume_answered` is dispatched. `known`
 * false: the sale is no longer tracked (a late answer), so nothing is shown or cleared for it.
 */
export function resumePlan(s: PendingState, saleId: string, result: ResumeDecision['do']): { known: boolean; clearCart: boolean } {
  if (!isTracked(s, saleId)) return { known: false, clearCart: false }
  return { known: true, clearCart: result === 'completed' && isOwn(s, saleId) && !s.edited }
}

// ---- The reducer ----

const newOrder = (s: PendingState, fresh: string): PendingState => ({
  ...s,
  key: fresh,
  held: null,
  sending: false,
  unanswered: false,
  recorded: false,
  edited: false,
})
const without = (s: PendingState, id: string): Tracked[] => s.sales.filter((t) => t.id !== id)
const upsert = (s: PendingState, t: Tracked): Tracked[] =>
  find(s, t.id) ? s.sales.map((x) => (x.id === t.id ? t : x)) : [...s.sales, t]

/** Invariants kept after every event. */
function settle(s: PendingState): PendingState {
  let next = s
  // a held sale whose code is now shown is no longer "not charged"
  if (next.held?.online && find(next, next.held.saleId)?.shown) next = { ...next, held: null }
  const shown = next.showing ? find(next, next.showing) : undefined
  if (!shown || shown.phase !== 'open') {
    const first = next.sales.find((t) => t.phase === 'open')
    if ((first?.id ?? null) !== next.showing) next = { ...next, showing: first?.id ?? null }
  }
  if (next.aside && !next.sales.some(needsCheck)) next = { ...next, aside: false }
  return next
}

/** `fresh`: an unused Idempotency-Key, taken only when the event starts a new order. */
export function reduce(state: PendingState, ev: PendingEvent, fresh: string): PendingState {
  // any answer of the request that is out ends "out"
  const answered = 'key' in ev && ev.key === state.out ? { ...state, out: null } : state
  return settle(step(answered, ev, fresh))
}

/**
 * The register is opened again in the same page load (the cashier came back from another page): read as after a
 * reload, except that a request of this page load that is still out is still known to be out.
 */
export function reopened(s: PendingState, fresh: string): PendingState {
  return { ...rehydrate(serialize(s), null, fresh), out: s.out, completed: s.completed }
}

function step(s: PendingState, ev: PendingEvent, fresh: string): PendingState {
  switch (ev.type) {
    case 'sale_sending': {
      if (ownSale(s)?.shown || s.recorded) return s // nothing goes out (`sendPlan`)
      // An online sale was written but never charged and no code was shown: another method is another sale.
      const next =
        s.held?.online && (s.held.methodId !== ev.methodId || s.held.bank !== (ev.bank ?? null)) ? newOrder(s, fresh) : s
      // In doubt from now until an answer: stored before the request, so a reload in the middle still knows.
      return { ...next, sending: true, out: next.key }
    }
    case 'sale_paid': {
      const next = { ...s, sales: s.sales.filter((t) => t.key !== ev.key) }
      if (ev.key !== s.key) return next
      // The cart is this sale's order unless it was edited since (an edit while a request may be out sets `edited`).
      const completed: Completed = { seq: (s.completed?.seq ?? 0) + 1, clearCart: !s.edited, sale: ev.sale ?? null, seen: false }
      return { ...newOrder(next, fresh), completed }
    }
    case 'completed_seen':
      return s.completed && !s.completed.seen ? { ...s, completed: { ...s.completed, seen: true } } : s
    case 'sale_awaiting': {
      const sales = upsert(s, { id: ev.saleId, key: ev.key, shown: true, phase: ev.readable ? 'open' : 'unchecked' })
      // `recorded` is left as it is: the sale is on its waiting screen, and its end starts the new order
      return ev.key === s.key ? { ...s, sales, held: null, sending: false, unanswered: false } : { ...s, sales }
    }
    case 'sale_held': {
      const known = find(s, ev.saleId)
      const sales = !ev.online
        ? s.sales
        : upsert(s, known ? { ...known, key: ev.key } : { id: ev.saleId, key: ev.key, shown: false, phase: 'held' })
      if (ev.key !== s.key) return { ...s, sales }
      // `recorded` is left as it is: an answer that comes after the order was cleared, edited or reopened says the
      // sale exists, not that the order on screen is still its order
      return { ...s, sales, held: { saleId: ev.saleId, methodId: ev.methodId, online: ev.online, bank: ev.bank ?? null }, sending: false, unanswered: false }
    }
    case 'sale_cancelled': {
      const next = { ...s, sales: without(s, ev.saleId) }
      return ev.key === s.key ? newOrder(next, fresh) : next
    }
    case 'sale_mismatch':
      return ev.key === s.key ? { ...s, recorded: true, sending: false } : s
    case 'sale_unanswered':
      return ev.key === s.key ? { ...s, unanswered: true, sending: false } : s
    case 'sale_refused':
      return ev.key === s.key && s.sending ? { ...s, sending: false } : s
    case 'cart_edited': {
      if (s.held?.online && !ownSale(s)?.shown) return newOrder(s, fresh)
      // A sale may exist under the key and the order is now another one: an order that happens to equal the lost one
      // must not be answered with it.
      const doubtful = inDoubt(s) || heldOffline(s)
      if (doubtful && !s.recorded) return { ...s, recorded: true, edited: true }
      // `edited` also under doubt or `recorded`: a paid answer that comes later must not clear another order's cart
      if ((ownSale(s) || doubtful || s.recorded) && !s.edited) return { ...s, edited: true }
      return s
    }
    case 'order_cleared': {
      if (ownSale(s) || s.held?.online) return newOrder(s, fresh)
      if ((s.held || inDoubt(s)) && !s.recorded) return { ...s, recorded: true }
      return s
    }
    case 'recorded_acked':
      return s.out === s.key ? s : newOrder(s, fresh)
    case 'sale_picked': {
      const known = find(s, ev.saleId)
      const sales = upsert(s, known ? { ...known, shown: true, phase: 'open' } : { id: ev.saleId, key: null, shown: true, phase: 'open' })
      return { ...s, sales, showing: ev.saleId }
    }
    case 'sale_finished': {
      const t = find(s, ev.saleId)
      if (!t) return s
      const next = { ...s, sales: without(s, ev.saleId) }
      return t.key === s.key ? newOrder(next, fresh) : next
    }
    case 'resume_answered': {
      const t = find(s, ev.saleId)
      if (!t) return s
      // never charged, no code shown, the order moved on: it is only watched until it ends
      if (leftBehind(s, t) && (ev.result === 'wait' || ev.result === 'retry')) return s
      if (ev.result === 'wait') return { ...s, sales: upsert(s, { ...t, shown: true, phase: 'open' }) }
      if (ev.result === 'retry') return { ...s, sales: upsert(s, { ...t, phase: 'unreachable' }) }
      const next = { ...s, sales: without(s, ev.saleId) }
      return t.key === s.key ? newOrder(next, fresh) : next
    }
    case 'set_aside':
      return s.sales.some(needsCheck) ? { ...s, aside: true } : s
  }
}

// ---- Across a reload ----

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const uuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)
/** More than a till can have open at once; the rest of a tampered record is dropped. */
export const MAX_TRACKED = 20

/** What is kept per tab: ids, keys and flags only. Never an amount, a QR or a name. */
export function serialize(s: PendingState): string {
  return JSON.stringify({
    v: 1,
    key: s.key,
    held: s.held,
    sending: s.sending,
    unanswered: s.unanswered,
    recorded: s.recorded,
    edited: s.edited,
    sales: s.sales.map(({ id, key, shown }) => ({ id, key, shown })),
  })
}

function parse(text: string | null): unknown {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/**
 * The state after a reload, from the stored text (and the record of the earlier format, `{ id, own }` or the id
 * alone). Everything is validated; what does not fit is dropped. Nothing this page load knew survives: every sale
 * must be asked again (`unchecked`), no screen is showing and the gate is not aside. Never throws.
 */
export function rehydrate(text: string | null, legacyText: string | null, fresh: string): PendingState {
  const raw = parse(text)
  const legacy = parse(legacyText)
  const old = uuid(legacy) ? { id: legacy, own: true } : isObject(legacy) && uuid(legacy.id) ? { id: legacy.id, own: legacy.own !== false } : null
  let state = initialState(fresh)
  if (isObject(raw) && raw.v === 1 && uuid(raw.key)) {
    const h = raw.held
    const held: Held | null =
      isObject(h) && uuid(h.saleId) && typeof h.methodId === 'string' && h.methodId.length > 0 && h.methodId.length <= 64
        ? { saleId: h.saleId, methodId: h.methodId, online: h.online === true, bank: typeof h.bank === 'string' && /^[A-Za-z0-9_-]{1,30}$/.test(h.bank) ? h.bank : null }
        : null
    const sales: Tracked[] = []
    for (const t of Array.isArray(raw.sales) ? raw.sales : []) {
      if (sales.length >= MAX_TRACKED) break
      if (!isObject(t) || !uuid(t.id) || sales.some((x) => x.id === t.id)) continue
      // unknown flags read as the careful value: a code may have been shown
      sales.push({ id: t.id, key: uuid(t.key) ? t.key : null, shown: t.shown !== false, phase: 'unchecked' })
    }
    // A request that was out when the page went away, or one that was never answered: a sale may exist under the key
    // and nobody can say the order on screen is still that one. The cashier checks before anything is sent.
    const doubt = raw.sending === true || raw.unanswered === true
    // A cash or EDC sale held for the job exists whatever this screen knows (it may be completed by now): Bayar must
    // not replay it after a reload or reopen, the cashier checks Riwayat first (UMK-2049).
    const recorded = raw.recorded === true || doubt || (held !== null && !held.online)
    // Clean (nothing may exist under the stored key: no doubt, no held sale, no tracked sale): a fresh key, so the
    // next sale never meets an old one (UMK-2050). With any of those the key stays.
    const clean = !recorded && held === null && sales.length === 0 && !old
    state = { ...state, key: clean ? state.key : raw.key, held, unanswered: doubt, recorded, edited: clean ? false : raw.edited === true, sales }
  }
  if (old && !find(state, old.id) && state.sales.length < MAX_TRACKED)
    state = { ...state, sales: [...state.sales, { id: old.id, key: old.own ? state.key : null, shown: true, phase: 'unchecked' }] }
  return settle(state)
}
