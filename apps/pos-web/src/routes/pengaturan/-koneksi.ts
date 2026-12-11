// Koneksi asisten (A6, design 82 v8): the owner's page of outside services. Pure logic, tested on its own.

export type ConnectionState = 'link' | 'unavailable' | 'not_connected' | 'pending' | 'connected' | 'needs_reauth'

export type Connection = {
  id: string
  name: string
  use: string
  state: ConnectionState
  usedBy: string[]
}

const STATES: ConnectionState[] = ['link', 'unavailable', 'not_connected', 'pending', 'connected', 'needs_reauth']

/** Every status in words (design 82: never colour alone). */
export const STATE_TEXT: Record<ConnectionState, string> = {
  link: 'Siap, lewat tautan',
  unavailable: 'Belum tersedia',
  not_connected: 'Belum terhubung',
  pending: 'Menunggu masuk',
  connected: 'Terhubung',
  needs_reauth: 'Perlu masuk lagi',
}

export const STATE_TONE: Record<ConnectionState, 'success' | 'warning' | 'neutral'> = {
  link: 'success',
  connected: 'success',
  needs_reauth: 'warning',
  pending: 'warning',
  not_connected: 'neutral',
  unavailable: 'neutral',
}

const PERSONA_NAMES: Record<string, string> = {
  kasir: 'Kasir',
  stok: 'Stok',
  keuangan: 'Keuangan',
  promo: 'Promo',
}

export function usedByText(ids: string[]): string {
  const names = ids.map((i) => PERSONA_NAMES[i]).filter(Boolean)
  return names.length ? `Dipakai Asisten ${names.join(', ')}` : 'Belum dipakai asisten'
}

/** What the owner can do with it: the one button of the row. */
export function actionOf(state: ConnectionState): 'connect' | 'reconnect' | 'check' | 'disconnect' | null {
  if (state === 'not_connected') return 'connect'
  if (state === 'needs_reauth') return 'reconnect'
  if (state === 'pending') return 'check'
  if (state === 'connected') return 'disconnect'
  return null
}

export function parseConnections(body: unknown): Connection[] {
  const list = (body as { connections?: unknown } | null)?.connections
  if (!Array.isArray(list)) return []
  return list.flatMap((raw): Connection[] => {
    const c = raw as Record<string, unknown> | null
    if (!c || typeof c.id !== 'string' || typeof c.name !== 'string') return []
    return [
      {
        id: c.id,
        name: c.name,
        use: typeof c.use === 'string' ? c.use : '',
        state: STATES.includes(c.state as ConnectionState) ? (c.state as ConnectionState) : 'unavailable',
        usedBy: Array.isArray(c.usedBy) ? c.usedBy.filter((u): u is string => typeof u === 'string') : [],
      },
    ]
  })
}

/** The provider's sign-in page, only an https address (pos-api checks the same). */
export function safeRedirect(url: unknown): string | null {
  if (typeof url !== 'string') return null
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null
  } catch {
    return null
  }
}

export type OutboundRow = {
  id: string
  persona: string | null
  connector: string
  action: string
  target: string
  actorKind: 'owner' | 'cashier'
  createdAt: string
}

export function personaLabel(id: string | null): string {
  return id && PERSONA_NAMES[id] ? `Asisten ${PERSONA_NAMES[id]}` : 'Asisten POS'
}

export function parseOutbound(body: unknown): { rows: OutboundRow[]; total: number } {
  const b = body as { data?: unknown; total?: unknown } | null
  const rows = Array.isArray(b?.data)
    ? b.data.flatMap((raw): OutboundRow[] => {
        const r = raw as Record<string, unknown> | null
        if (!r || typeof r.id !== 'string' || typeof r.action !== 'string' || typeof r.createdAt !== 'string') return []
        return [
          {
            id: r.id,
            persona: typeof r.persona === 'string' ? r.persona : null,
            connector: typeof r.connector === 'string' ? r.connector : '',
            action: r.action,
            target: typeof r.target === 'string' ? r.target : '',
            actorKind: r.actorKind === 'cashier' ? 'cashier' : 'owner',
            createdAt: r.createdAt,
          },
        ]
      })
    : []
  return { rows, total: Number(b?.total) || 0 }
}
