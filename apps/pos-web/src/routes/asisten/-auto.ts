import { rupiah } from '../../lib/rupiah'
import { parseDraft, type Draft } from './-assistant'

// Asisten otomatis (design 81, plan 2026-12-11-007): what the screens show of pos-api's automatic messages. pos-api
// decides who sees what (a cashier gets stock and kasbon alerts only, without the assistant's words); these only read.

export type AutoKind = 'summary' | 'alerts' | 'promo'
export type AlertKind = 'stock_low' | 'kasbon_due' | 'sales_drop' | 'unsold_30' | 'cash_diff'

export type StockRow = { name: string; onHand: number; unit: string; out: boolean }
export type Alert =
  | { kind: 'stock_low'; total: number; rows: StockRow[] }
  | { kind: 'kasbon_due'; count: number; amount: number }
  | { kind: 'sales_drop'; sales: number; usual: number; dropPercent: number }
  | { kind: 'unsold_30'; total: number; names: string[] }
  | { kind: 'cash_diff'; shifts: number; amount: number }

export type Message = {
  id: string
  kind: AutoKind
  day: string
  status: 'ready' | 'failed' | 'paused'
  body: string | null
  credits: number
  reason: string | null
  isNew: boolean
  draft: Draft | null
  at: string
  alerts: Alert[]
  week: { day: string; sales: number }[]
}

export type Home = {
  enabled: boolean
  summaryOn: boolean
  hour: number
  showPrompt: boolean
  newCount: number
  summary: Message | null
  alerts: Message | null
  promo: Message | null
  quota: { available: number; free: number; paid: number; monthlyCap: number; autoSpent: number } | null
}

export type Settings = {
  enabled: boolean
  summary: boolean
  alerts: boolean
  promo: boolean
  hour: number
  alertKinds: AlertKind[]
  monthlyCap: number
  aiEnabled: boolean
  monthlyEstimate: number
}

export const KIND_TITLE: Record<AutoKind, string> = {
  summary: 'Ringkasan pagi',
  alerts: 'Peringatan usaha',
  promo: 'Ide promo mingguan',
}
export const KIND_CREDITS: Record<AutoKind, number> = { summary: 1, alerts: 1, promo: 2 }

export const ALERT_CHOICES: { kind: AlertKind; label: string }[] = [
  { kind: 'stock_low', label: 'Stok menipis' },
  { kind: 'kasbon_due', label: 'Kasbon jatuh tempo' },
  { kind: 'sales_drop', label: 'Penjualan turun dibanding biasanya' },
  { kind: 'unsold_30', label: 'Produk tidak laku 30 hari' },
  { kind: 'cash_diff', label: 'Selisih kas saat tutup kasir' },
]
const ALERT_KINDS = ALERT_CHOICES.map((c) => c.kind)
export const HOURS = [5, 6, 7, 8, 9, 10, 11] as const

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0)
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : null)

function parseAlert(v: unknown): Alert | null {
  const a = obj(v)
  if (!a) return null
  switch (a.kind) {
    case 'stock_low':
      return {
        kind: 'stock_low',
        total: num(a.total),
        rows: (Array.isArray(a.rows) ? a.rows : [])
          .map(obj)
          .filter((r): r is Record<string, unknown> => r !== null)
          .slice(0, 10)
          .map((r) => ({ name: str(r.name), onHand: num(r.onHand), unit: str(r.unit), out: r.out === true })),
      }
    case 'kasbon_due':
      return { kind: 'kasbon_due', count: num(a.count), amount: num(a.amount) }
    case 'sales_drop':
      return { kind: 'sales_drop', sales: num(a.sales), usual: num(a.usual), dropPercent: num(a.dropPercent) }
    case 'unsold_30':
      return {
        kind: 'unsold_30',
        total: num(a.total),
        names: (Array.isArray(a.names) ? a.names : []).map(str).filter(Boolean).slice(0, 10),
      }
    case 'cash_diff':
      return { kind: 'cash_diff', shifts: num(a.shifts), amount: num(a.amount) }
    default:
      return null
  }
}

/** One message as pos-api answers it, or null. */
export function parseMessage(v: unknown): Message | null {
  const m = obj(v)
  if (!m || typeof m.id !== 'string' || !['summary', 'alerts', 'promo'].includes(m.kind as string)) return null
  const status = m.status === 'failed' || m.status === 'paused' ? m.status : 'ready'
  const facts = obj(m.facts) ?? {}
  return {
    id: m.id,
    kind: m.kind as AutoKind,
    day: str(m.day),
    status,
    body: typeof m.body === 'string' && m.body.trim() ? m.body : null,
    credits: num(m.credits),
    reason: typeof m.reason === 'string' ? m.reason : null,
    isNew: m.isNew === true,
    draft: m.draft ? parseDraft(m.draft) : null,
    at: str(m.at),
    alerts: (Array.isArray(facts.alerts) ? facts.alerts : []).map(parseAlert).filter((a): a is Alert => a !== null),
    week: (Array.isArray(facts.week) ? facts.week : [])
      .map(obj)
      .filter((d): d is Record<string, unknown> => d !== null)
      .slice(0, 7)
      .map((d) => ({ day: str(d.day), sales: num(d.sales) })),
  }
}

export function parseHome(v: unknown): Home | null {
  const h = obj(v)
  if (!h) return null
  const q = obj(h.quota)
  return {
    enabled: h.enabled === true,
    summaryOn: h.summaryOn === true,
    hour: num(h.hour) || 7,
    showPrompt: h.showPrompt === true,
    newCount: num(h.newCount),
    summary: parseMessage(h.summary),
    alerts: parseMessage(h.alerts),
    promo: parseMessage(h.promo),
    quota: q
      ? {
          available: num(q.available),
          free: num(q.free),
          paid: num(q.paid),
          monthlyCap: num(q.monthlyCap),
          autoSpent: num(q.autoSpent),
        }
      : null,
  }
}

export function parseSettings(v: unknown): Settings | null {
  const s = obj(v)
  if (!s) return null
  return {
    enabled: s.enabled === true,
    summary: s.summary === true,
    alerts: s.alerts === true,
    promo: s.promo === true,
    hour: num(s.hour) || 7,
    alertKinds: (Array.isArray(s.alertKinds) ? s.alertKinds : []).filter((k): k is AlertKind =>
      ALERT_KINDS.includes(k as AlertKind),
    ),
    monthlyCap: num(s.monthlyCap),
    aiEnabled: s.aiEnabled === true,
    monthlyEstimate: num(s.monthlyEstimate),
  }
}

export type MessagePage = { items: Message[]; page: number; perPage: number; total: number }
export function parseMessagePage(v: unknown): MessagePage {
  const p = obj(v) ?? {}
  return {
    items: (Array.isArray(p.items) ? p.items : []).map(parseMessage).filter((m): m is Message => m !== null),
    page: num(p.page) || 1,
    perPage: num(p.perPage) || 10,
    total: num(p.total),
  }
}

/** "07.00" */
export const hourText = (h: number) => `${String(h).padStart(2, '0')}.00`

/** "Memakai 1 kredit" for a message that was made; nothing for one that cost nothing. */
export function costText(m: Pick<Message, 'credits'>): string | null {
  return m.credits > 0 ? `Memakai ${m.credits} kredit` : null
}

/** One alert in plain words, from the rules alone (the till sees only these). */
export function alertLine(a: Alert): string {
  switch (a.kind) {
    case 'stock_low':
      return a.total === 1 ? `Stok ${a.rows[0]?.name ?? '1 produk'} menipis.` : `${a.total} produk stoknya menipis.`
    case 'kasbon_due':
      return `${a.count} kasbon jatuh tempo, jumlah ${rupiah(a.amount)}.`
    case 'sales_drop':
      return `Penjualan kemarin ${rupiah(a.sales)}, turun ${a.dropPercent}% dari biasanya.`
    case 'unsold_30':
      return `${a.total} produk tidak laku 30 hari.`
    case 'cash_diff':
      return `Ada selisih kas ${rupiah(a.amount)} di ${a.shifts} tutup kasir kemarin.`
  }
}

export const ALERT_LINKS: Record<AlertKind, { to: string; search?: Record<string, string>; params?: Record<string, string>; label: string }> = {
  stock_low: { to: '/catalog/products', search: { stock: 'low' }, label: 'Lihat stok menipis' },
  kasbon_due: { to: '/piutang', search: { status: 'open' }, label: 'Lihat kasbon jatuh tempo' },
  sales_drop: { to: '/laporan/$jenis', params: { jenis: 'penjualan' }, label: 'Lihat laporan penjualan' },
  unsold_30: { to: '/laporan/$jenis', params: { jenis: 'produk' }, label: 'Lihat produk tidak laku' },
  cash_diff: { to: '/laporan/$jenis', params: { jenis: 'shift' }, label: 'Lihat laporan kasir' },
}

/** The words of a message: the assistant's, or the rules' own lines when the assistant did not write any. */
export function messageText(m: Message): string {
  if (m.body) return m.body
  if (m.kind === 'alerts') return m.alerts.map(alertLine).join(' ')
  return ''
}

/** The card's heading for a message that was not made. */
export function stateTitle(m: Message): string {
  const t = KIND_TITLE[m.kind]
  if (m.status === 'failed') return `${t} belum bisa dibuat`
  if (m.status === 'paused') return m.reason === 'cap' ? 'Batas otomatis tercapai' : `${t} dijeda`
  return t
}

/** Why a paused or failed message was not made, and what happens next. */
export function stateText(m: Message, home: Pick<Home, 'quota'> | null): string {
  if (m.status === 'failed')
    return 'Asisten belum bisa dihubungi. Kredit tidak terpakai. Dicoba lagi sendiri tiap jam sampai 10.00, lalu nanti malam.'
  if (m.reason === 'cap') {
    const q = home?.quota
    return q
      ? `Terpakai ${q.autoSpent} dari batas ${q.monthlyCap} kredit otomatis bulan ini. Sisa kuota ${q.available} kredit.`
      : 'Batas kredit otomatis bulan ini sudah tercapai.'
  }
  if (m.reason === 'off') return 'Asisten belum aktif di POS ini.'
  const q = home?.quota
  return q
    ? `Sisa kuota ${q.available} kredit. 30 kredit disisakan untuk tanya jawab, jadi asisten otomatis berhenti.`
    : 'Sisa kuota tinggal sedikit, jadi asisten otomatis berhenti.'
}

/** "100 kredit (30 gratis + 70 dibeli)" */
export function quotaText(q: NonNullable<Home['quota']>): string {
  return `${q.available} kredit (${q.free} gratis + ${q.paid} dibeli)`
}

/** The settings screen's estimate line. */
export function estimateText(s: Pick<Settings, 'enabled' | 'summary' | 'alerts' | 'promo' | 'monthlyCap'>): string {
  if (!s.enabled || (!s.summary && !s.alerts && !s.promo)) return 'Asisten otomatis mati. Tidak ada kredit terpakai.'
  const est = (s.summary ? 30 : 0) + (s.alerts ? 30 : 0) + (s.promo ? 10 : 0)
  const base = `Perkiraan paling banyak ${est} kredit per bulan.`
  if (s.monthlyCap <= 0) return `${base} Batas 0, jadi asisten otomatis tidak berjalan.`
  if (est <= s.monthlyCap) return `${base} Masih di bawah batas ${s.monthlyCap}.`
  const day = Math.max(1, Math.floor((s.monthlyCap / est) * 30))
  return `${base} Batas ${s.monthlyCap}, jadi berhenti sekitar tanggal ${day}. Naikkan batas atau matikan satu jenis.`
}

const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
/** "Kemarin" for the last day of the week, else the weekday name. */
export function weekLabel(day: string, i: number, n: number): string {
  if (i === n - 1) return 'Kemarin'
  const d = new Date(`${day}T00:00:00Z`)
  return Number.isNaN(d.getTime()) ? day : DAYS[d.getUTCDay()]
}

/** Bar widths in per cent of the week's best day (0 when the week sold nothing). */
export function weekBars(week: { sales: number }[]): number[] {
  const top = Math.max(0, ...week.map((d) => d.sales))
  return week.map((d) => (top > 0 ? Math.round((Math.max(0, d.sales) * 100) / top) : 0))
}
