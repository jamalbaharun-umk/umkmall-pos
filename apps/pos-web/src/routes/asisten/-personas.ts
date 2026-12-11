// Preset assistants (A6, design 82 v8): the screen's pure logic, tested on its own.

export type PersonaId = 'kasir' | 'stok' | 'keuangan' | 'promo'
export const PERSONA_IDS: PersonaId[] = ['kasir', 'stok', 'keuangan', 'promo']
export type PersonaState = 'ready' | 'off' | 'locked'
export type Persona = {
  id: PersonaId
  name: string
  job: string
  access: 'all' | 'owner' | 'staff'
  connectors: string[]
  state: PersonaState
}

/** The status in words, never colour alone (design 82: Siap, Mati, Terkunci). */
export const STATE_TEXT: Record<PersonaState, string> = { ready: 'Siap', off: 'Mati', locked: 'Terkunci' }

/** Who may use it, for the locked reason and the settings list. */
export function accessText(p: Pick<Persona, 'access'>): string {
  if (p.access === 'owner') return 'Hanya pemilik'
  if (p.access === 'staff') return 'Pemilik dan admin'
  return 'Semua peran'
}

const isId = (v: unknown): v is PersonaId => typeof v === 'string' && (PERSONA_IDS as string[]).includes(v)

/** `GET /assistant/personas` as the screen needs it; anything unreadable is left out. */
export function parsePersonas(body: unknown): Persona[] {
  const list = (body as { personas?: unknown } | null)?.personas
  if (!Array.isArray(list)) return []
  return list.flatMap((raw): Persona[] => {
    const p = raw as Record<string, unknown> | null
    if (!p || !isId(p.id) || typeof p.name !== 'string') return []
    return [
      {
        id: p.id,
        name: p.name,
        job: typeof p.job === 'string' ? p.job : '',
        access: p.access === 'owner' || p.access === 'staff' ? p.access : 'all',
        connectors: Array.isArray(p.connectors) ? p.connectors.filter((c): c is string => typeof c === 'string') : [],
        state: p.state === 'ready' || p.state === 'off' ? p.state : 'locked',
      },
    ]
  })
}

/** The picker: "Otomatis" only when two or more are ready (one assistant needs no routing). */
export function pickerChoices(list: Persona[]): { id: 'auto' | PersonaId; label: string; disabled: boolean; note: string | null }[] {
  const ready = list.filter((p) => p.state === 'ready')
  const out: { id: 'auto' | PersonaId; label: string; disabled: boolean; note: string | null }[] = []
  if (ready.length > 1) out.push({ id: 'auto', label: 'Otomatis', disabled: false, note: null })
  for (const p of list) {
    if (p.state === 'off') continue
    out.push({
      id: p.id,
      label: p.name.replace(/^Asisten /, ''),
      disabled: p.state !== 'ready',
      note: p.state === 'locked' ? `${STATE_TEXT.locked}: ${accessText(p).toLowerCase()}` : null,
    })
  }
  return out
}

/** The choice to start with: Otomatis when offered, else the first ready one. */
export function firstChoice(list: Persona[]): 'auto' | PersonaId | null {
  const ready = list.filter((p) => p.state === 'ready')
  if (ready.length > 1) return 'auto'
  return ready[0]?.id ?? null
}

type PartLike = { type: string; data?: unknown; state?: string; output?: unknown }

export type Answerer = { id: PersonaId; name: string; routed: boolean }

/** "Dijawab Asisten Stok": the `data-persona` part pos-api puts first in a persona's answer. */
export function answererOf(parts: PartLike[]): Answerer | null {
  const part = parts.find((p) => p.type === 'data-persona')
  const d = part?.data as Record<string, unknown> | undefined
  if (!d || !isId(d.id) || typeof d.name !== 'string') return null
  return { id: d.id, name: d.name, routed: d.routed === true }
}

/**
 * What the answer really cost: the `data-credits` part pos-api sends just before the answer finishes (every model
 * call of the turn, by its real tokens). Null while the answer is still coming or when it was cut off.
 */
export function creditsUsedOf(parts: PartLike[]): number | null {
  const part = parts.find((p) => p.type === 'data-credits')
  const n = (part?.data as { credits?: unknown } | undefined)?.credits
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : null
}

export function answererText(a: Answerer): string {
  return a.routed ? `Dijawab ${a.name}, dipilih otomatis` : `Dijawab ${a.name}`
}

export type Handover = { from: PersonaId; to: PersonaId; toName: string; summary: string; locked: boolean }

/** A hand_over step's card: "Lanjutkan di Asisten X?". */
export function handoverOfPart(part: PartLike): Handover | null {
  if (part.state !== 'output-available') return null
  const h = (part.output as { handover?: Record<string, unknown> } | null)?.handover
  if (!h || !isId(h.from) || !isId(h.to) || typeof h.toName !== 'string' || typeof h.summary !== 'string') return null
  return { from: h.from, to: h.to, toName: h.toName, summary: h.summary.slice(0, 600), locked: h.locked === true }
}

export type WaMessage = { persona: PersonaId | null; supplierId: string | null; supplierName: string | null; text: string }

/** A prepare_whatsapp step's card. */
export function waMessageOfPart(part: PartLike): WaMessage | null {
  if (part.state !== 'output-available') return null
  const w = (part.output as { waMessage?: Record<string, unknown> } | null)?.waMessage
  if (!w || typeof w.text !== 'string' || !w.text.trim()) return null
  return {
    persona: isId(w.persona) ? w.persona : null,
    supplierId: typeof w.supplierId === 'string' ? w.supplierId : null,
    supplierName: typeof w.supplierName === 'string' ? w.supplierName : null,
    text: w.text.slice(0, 1_000),
  }
}

/** "0812-3456 7890" or "+62 812..." -> "62812..." for wa.me; null when it is not an Indonesian mobile number. */
export function waNumber(phone: string): string | null {
  const digits = phone.replace(/\D/g, '')
  const local = digits.startsWith('62') ? digits.slice(2) : digits.startsWith('0') ? digits.slice(1) : digits
  if (!/^8\d{7,12}$/.test(local)) return null
  return `62${local}`
}

/** The wa.me link: to the number when there is one, else WhatsApp asks whom to send it to. */
export function waLink(text: string, phone: string | null): string {
  const n = phone ? waNumber(phone) : null
  return `https://wa.me/${n ?? ''}?text=${encodeURIComponent(text)}`
}
