import type { MemberOption } from './-api'

// r8-03: a till that opened without signal still has to find a kasbon customer. The picker keeps the names it has
// seen (name and code only, like the picker itself: no phone, no address) and searches them when there is no answer.

type Store = Pick<Storage, 'getItem' | 'setItem'>
const KEY = 'pos.member-picker.v1'
const MAX_KEPT = 1000

const isOption = (x: unknown): x is MemberOption =>
  !!x &&
  typeof (x as MemberOption).id === 'string' &&
  typeof (x as MemberOption).name === 'string' &&
  typeof (x as MemberOption).code === 'string'

function readKept(store: Store | null): MemberOption[] {
  try {
    const raw = JSON.parse(store?.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(raw) ? raw.filter(isOption) : []
  } catch {
    return []
  }
}

/** Adds what the picker just answered; a customer seen again moves to the end, the oldest fall off. */
export function keepMembers(store: Store | null, rows: MemberOption[]) {
  try {
    const fresh = new Set(rows.map((r) => r.id))
    const next = [...readKept(store).filter((m) => !fresh.has(m.id)), ...rows.filter(isOption)].slice(-MAX_KEPT)
    store?.setItem(KEY, JSON.stringify(next))
  } catch {
    // a full or blocked storage only means no offline picker
  }
}

/** The kept customers whose name or code holds `q` (all of them for a blank `q`), first 50, by name. */
export function searchKept(store: Store | null, q: string): MemberOption[] {
  const s = q.trim().toLowerCase()
  return readKept(store)
    .filter((m) => !s || m.name.toLowerCase().includes(s) || m.code.toLowerCase().includes(s))
    .sort((a, b) => a.name.localeCompare(b.name, 'id'))
    .slice(0, 50)
}

/** Said when there is no signal and nothing kept: the till has never seen a customer on this phone. */
export const NO_KEPT_MEMBERS = 'Belum ada daftar pelanggan di HP ini. Buka kasir sekali dengan sinyal, lalu pilih pelanggan.'
export const KEPT_MEMBERS_NOTE = 'Tidak ada sinyal. Daftar ini dari HP dan bisa belum terbaru. Pelanggan baru butuh sinyal.'
