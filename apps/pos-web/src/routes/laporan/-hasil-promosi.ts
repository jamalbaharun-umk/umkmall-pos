import { rupiah } from '../../lib/rupiah'

// V3-09 (design 69) "Hasil promosi": pure parts of the report screen, tested apart. pos-api computes every figure.

export type PromoStatus = 'running' | 'ended' | 'upcoming'
export type Promo = { id: string; code: string; name: string; startDate: string; expired: string; status: PromoStatus }
export type CompareShift = 'previous' | 'week'
export type Window = {
  from: string
  to: string
  revenue: number
  orders: number
  averageOrder: number
  newCustomers: number
  returningCustomers: number
  ordersWithoutCustomer: number
}
export type PromoResult = {
  today: string
  shift: CompareShift
  days: number
  requestedTo: string
  running: boolean
  comparable: boolean
  before: Window
  during: Window
  change: { revenue: number; revenuePct: number | null; ordersPct: number | null; averageOrderPct: number | null }
  discountGiven: number
  vouchers: { code: string; name: string; uses: number; kuotaLeft: number; deleted?: boolean; discountGiven: number }[]
}
export type PromoSearch = { promo?: string; from?: string; to?: string; shift?: 'week' }

export const STATUS_LABEL: Record<PromoStatus, string> = { running: 'Berjalan', ended: 'Selesai', upcoming: 'Belum mulai' }
export const STATUS_TONE: Record<PromoStatus, 'success' | 'light' | 'warning'> = {
  running: 'success',
  ended: 'light',
  upcoming: 'warning',
}
export const NOTE =
  'Hari ramai, libur, atau gajian bisa ikut memengaruhi. Angka hanya dari penjualan di POS; struk yang dibatalkan tidak dihitung, jadi bisa beda dari Laporan produk.'
export const SHIFTS: { value: CompareShift; label: string }[] = [
  { value: 'previous', label: 'Hari sebelumnya' },
  { value: 'week', label: 'Minggu lalu' },
]

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const isDate = (v: unknown): v is string => typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(Date.parse(v))
const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)

/** The URL's search: a promotion id, own dates (both or neither), and the weekday shift. Anything else is dropped. */
export function asPromoSearch(s: Record<string, unknown>): PromoSearch {
  const out: PromoSearch = {}
  if (isId(s.promo)) out.promo = s.promo
  if (isDate(s.from) && isDate(s.to) && s.from <= s.to) {
    out.from = s.from
    out.to = s.to
  }
  if (s.shift === 'week') out.shift = 'week'
  return out
}

/** The promotion a plain link opens: the first one that has started (pos-api lists running ones first). */
export const defaultPromo = (promos: Promo[]) => promos.find((p) => p.status !== 'upcoming')

/** pos-api's longest range (`MAX_SPAN_DAYS`), in days counting both ends. */
export const MAX_WINDOW_DAYS = 366
const DAY_MS = 86_400_000
const minusDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) - n * DAY_MS).toISOString().slice(0, 10)

/**
 * A promotion's window as pos-api can read it: cut at the store's today (a running or long voucher), then to the last
 * MAX_WINDOW_DAYS days. `clipped` says the start moved, so the page can say so.
 */
export function clampWindow(from: string, to: string, today: string): { from: string; to: string; clipped: boolean } {
  const end = to > today ? today : to
  const earliest = minusDays(end, MAX_WINDOW_DAYS - 1)
  return from < earliest ? { from: earliest, to: end, clipped: true } : { from, to: end, clipped: false }
}

/**
 * What the page compares: own dates win (title of the promotion they came from, if any), else the chosen promotion's
 * own dates, else the default one, always clamped to what pos-api reads. Null when there is nothing to show yet.
 */
export function chosenWindow(
  promos: Promo[],
  s: PromoSearch,
  today: string,
): { promo?: Promo; from: string; to: string; clipped: boolean } | null {
  const picked = (s.promo && promos.find((p) => p.id === s.promo)) || (s.from ? undefined : defaultPromo(promos))
  if (s.from && s.to) return { promo: picked || undefined, ...clampWindow(s.from, s.to, today) }
  if (!picked) return null
  return { promo: picked, ...clampWindow(picked.startDate, picked.expired, today) }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const dm = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`

/**
 * "25 sampai 28 Nov", "28 Nov sampai 3 Des", "3 Des". The year is left out, as in the design, unless the range crosses
 * one (g69-17): "28 Des 2025 sampai 3 Jan 2026", or lies in another year than `today` (g69c-02): "1 sampai 5 Jan 2025".
 */
export function shortRange(from: string, to: string, today?: string): string {
  if (from.slice(0, 4) !== to.slice(0, 4)) return `${dm(from)} ${from.slice(0, 4)} sampai ${dm(to)} ${to.slice(0, 4)}`
  const year = today && today.slice(0, 4) !== from.slice(0, 4) ? ` ${from.slice(0, 4)}` : ''
  if (from === to) return `${dm(from)}${year}`
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8, 10))} sampai ${dm(to)}${year}`
  return `${dm(from)} sampai ${dm(to)}${year}`
}

/** A promotion's dates in the picker: "1 Jan 2025 sampai sekarang" while it runs, else its own range. */
export const promoDates = (p: Promo, today: string) =>
  p.status === 'running' ? `${shortRange(p.startDate, p.startDate, today)} sampai sekarang` : shortRange(p.startDate, p.expired, today)

/** "Selama promo 25 sampai 28 Nov" or, while it runs, "Berjalan, sampai hari ini (3 Des)". */
export const duringText = (r: PromoResult) =>
  r.running ? `Berjalan, sampai hari ini (${dm(r.today)})` : `Selama promo ${shortRange(r.during.from, r.during.to, r.today)}`

/** "Sebelum promo 21 sampai 24 Nov"; `inSentence` starts it lower case and keeps the month as written. */
export const beforeText = (r: PromoResult, inSentence = false) =>
  `${inSentence ? 'sebelum' : 'Sebelum'} promo ${shortRange(r.before.from, r.before.to, r.today)}`

/** The sentence by the main figure: revenue up or down, and the voucher discount given. Never "untung". */
export function headline(r: PromoResult): string {
  // Nothing sold before: no "naik", only what the promotion took (g69-06).
  if (!r.comparable) return `Omzet selama promo ${rupiah(r.during.revenue)}, diskon voucher diberikan ${rupiah(r.discountGiven)}.`
  const d = r.change.revenue
  const move = d === 0 ? 'Omzet sama' : `Omzet ${d > 0 ? 'naik' : 'turun'} ${rupiah(Math.abs(d))}`
  return `${move}, diskon voucher diberikan ${rupiah(r.discountGiven)}.`
}

/** Why there are no percents: no sale in the window before, named by its dates (the store may have sold earlier). */
export const noBeforeText = (r: PromoResult) =>
  `Tidak ada penjualan ${shortRange(r.before.from, r.before.to, r.today)}, jadi persen tidak dihitung.`

/** "+40%", "-12,5%", or nothing when there was no sale before to compare with. */
export function pctText(x: number | null): string | null {
  if (x === null) return null
  const s = Math.abs(x).toLocaleString('id-ID', { maximumFractionDigits: 1 })
  return x > 0 ? `+${s}%` : x < 0 ? `-${s}%` : '0%'
}

/** Two bars from zero: each as a percent of the larger. A figure above zero keeps a sliver. */
export function pairWidths(before: number, during: number): [number, number] {
  const max = Math.max(before, during)
  const w = (x: number) => (max <= 0 || x <= 0 ? 0 : Math.max(2, Math.round((x * 100) / max)))
  return [w(before), w(during)]
}

/** "37 dipakai, sisa kuota 63"; a voucher deleted since (V3f-04) has no quota to show: "4 dipakai, voucher sudah dihapus". */
export const voucherUseText = (v: { uses: number; kuotaLeft: number; deleted?: boolean }) =>
  v.deleted ? `${v.uses} dipakai, voucher sudah dihapus` : `${v.uses} dipakai, sisa kuota ${v.kuotaLeft}`

/** Customers are people; orders without a name are said apart and never added to them (verdict on design 69). */
export function customerNote(r: PromoResult): string {
  const b = r.before
  // P0069: "tanpa nama" alone left owners guessing; it means no customer was picked at the till.
  return `${r.during.ordersWithoutCustomer} pesanan tanpa nama pelanggan, artinya kasir tidak memilih pelanggan saat bayar. Pesanan ini tidak masuk hitungan Baru atau Kembali. Sebelum promo: ${b.newCustomers} baru, ${b.returningCustomers} kembali, ${b.ordersWithoutCustomer} pesanan tanpa nama pelanggan.`
}

/** The picker's search: name or code, any case. */
export function filterPromos(promos: Promo[], q: string): Promo[] {
  const t = q.trim().toLowerCase()
  if (!t) return promos
  return promos.filter((p) => p.name.toLowerCase().includes(t) || p.code.toLowerCase().includes(t))
}

const futureStartText = (today: string) => `Tanggal mulai paling lambat hari ini, ${dm(today)}.`

/**
 * g69c-03: own dates typed into the URL that start after today. Said before anything is asked, because cutting the window
 * at today would turn it into an end before its start and the wrong message.
 */
export const futureStartError = (s: PromoSearch, today: string) => (s.from && s.from > today ? futureStartText(today) : undefined)

/** What is wrong with a date range the "Ubah tanggal" form would send, and which field says it (g69-19). */
export function rangeProblem(from: string, to: string, today: string): { on: 'from' | 'to'; message: string } | undefined {
  if (!isDate(from)) return { on: 'from', message: 'Isi tanggal mulai' }
  if (!isDate(to)) return { on: 'to', message: 'Isi tanggal akhir' }
  if (from > today) return { on: 'from', message: futureStartText(today) }
  if (from > to) return { on: 'to', message: 'Tanggal akhir tidak boleh sebelum tanggal mulai' }
  if (clampWindow(from, to, today).clipped)
    return { on: 'from', message: `Rentang paling lama ${MAX_WINDOW_DAYS} hari sampai hari ini. Pilih tanggal mulai yang lebih baru.` }
  return undefined
}

/** A date range the "Ubah tanggal" form can send, or its message. */
export const rangeError = (from: string, to: string, today: string): string | undefined => rangeProblem(from, to, today)?.message
