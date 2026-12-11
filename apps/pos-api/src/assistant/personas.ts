import type { PosSession } from '../tenancy/session';
import type { Permission } from '../staff/permissions';

/**
 * Preset assistants (A6, design 82): each has its own job, tools, fixed price per task and who may use it. People
 * cannot change a persona's tools; the owner only turns personas on and off. What a persona may call is always its
 * own list cut down to the asker's permissions, so a persona never widens anyone's access.
 */
export const PERSONA_IDS = ['kasir', 'stok', 'keuangan', 'promo'] as const;
export type PersonaId = (typeof PERSONA_IDS)[number];

/** Who may use a persona: everyone, holders of one permission, or the owner alone. */
export type PersonaAccess = 'all' | 'owner' | { permission: Permission };

export type Persona = {
  id: PersonaId;
  name: string;
  /** One line on what it does, in the shop's words (shown on the screen and given to the coordinator). */
  job: string;
  access: PersonaAccess;
  /** Credits one task costs, shown before it runs. */
  price: number;
  /** Read tools it may call (names in ASSISTANT_TOOLS), before the asker's permissions cut them. */
  tools: readonly string[];
  /** Write tools it may prepare as drafts (names in WRITE_TOOLS), with the owner's "Mencatat" switch on. */
  writes: readonly string[];
  /** Connectors it may use (design 82 screen 3d). */
  connectors: readonly ConnectorId[];
  /** Its standing brief for the model (English, like every instruction). */
  brief: string;
};

export const CONNECTOR_IDS = [
  'whatsapp',
  'googlesheets',
  'gmail',
  'googledrive',
  'googlecalendar',
  'instagram',
  'facebook',
  'canva',
] as const;
export type ConnectorId = (typeof CONNECTOR_IDS)[number];

export const PERSONAS: Record<PersonaId, Persona> = {
  kasir: {
    id: 'kasir',
    name: 'Asisten Kasir',
    job: 'Bantu di kasir: cari harga, cek stok, lihat kasbon pelanggan.',
    access: 'all',
    price: 1,
    tools: [
      'search_products',
      'get_product_stock',
      'list_categories',
      'current_shift',
      'list_receivables',
    ],
    writes: ['add_customer'],
    connectors: [],
    brief:
      'You are Asisten Kasir, the till helper. You look up prices and stock, the open till session, and kasbon balances. Answer fast and short: the person is serving a customer.',
  },
  stok: {
    id: 'stok',
    name: 'Asisten Stok',
    job: 'Pantau stok menipis dan susun daftar belanja.',
    access: { permission: 'catalog.manage' },
    price: 1,
    tools: [
      'search_products',
      'get_product_stock',
      'list_categories',
      'product_report',
      'business_alerts',
      'list_suppliers',
    ],
    writes: ['create_product'],
    connectors: ['googlesheets', 'gmail', 'whatsapp'],
    brief:
      'You are Asisten Stok, the stock keeper. You find products running low or not selling, and you write a shopping list (product, how many, from the figures you looked up). You may prepare a WhatsApp message to a supplier; it is only opened when the person taps it.',
  },
  keuangan: {
    id: 'keuangan',
    name: 'Asisten Keuangan',
    job: 'Rangkum untung, kas dan kasbon. Siapkan data untuk bank.',
    access: 'owner',
    price: 1,
    tools: [
      'store_summary',
      'sales_report',
      'profit_loss',
      'business_health',
      'business_alerts',
      'list_receivables',
    ],
    writes: ['record_expense'],
    connectors: ['googlesheets', 'googledrive', 'gmail'],
    brief:
      'You are Asisten Keuangan, the bookkeeper. You explain sales, gross profit, expenses, cash and kasbon in plain words, and the business health report a bank may ask for. Never give a credit score or a loan decision.',
  },
  promo: {
    id: 'promo',
    name: 'Asisten Promo',
    job: 'Beri ide voucher dan pesan promo untuk pelanggan.',
    access: { permission: 'vouchers.manage' },
    price: 2,
    tools: ['store_summary', 'product_report', 'search_products'],
    writes: ['create_voucher'],
    connectors: [
      'instagram',
      'facebook',
      'canva',
      'googlecalendar',
      'whatsapp',
    ],
    brief:
      'You are Asisten Promo, the promotions helper. From what sells and what does not, you suggest one concrete voucher or promo (name, discount, days, hours) and a short promo message. A promo message never names, pictures or numbers a customer.',
  },
};

export function personaOf(id: string): Persona | null {
  return (PERSONA_IDS as readonly string[]).includes(id)
    ? PERSONAS[id as PersonaId]
    : null;
}

/** May this person use the persona at all (before the owner's on/off switch)? */
export function mayUse(
  p: Persona,
  s: Pick<PosSession, 'kind'>,
  has: (perm: Permission) => boolean,
): boolean {
  if (p.access === 'all') return true;
  if (p.access === 'owner') return s.kind === 'owner';
  return has(p.access.permission);
}

/** Personas on by default for a store that never chose: Asisten Kasir alone (design 82 flow 1). */
export const DEFAULT_PERSONAS: readonly PersonaId[] = ['kasir'];

/** How the screen sees a persona for this person: its state word decides what the card shows. */
export type PersonaState = 'ready' | 'off' | 'locked';

export function personaState(
  p: Persona,
  enabled: readonly string[],
  s: Pick<PosSession, 'kind'>,
  has: (perm: Permission) => boolean,
): PersonaState {
  if (!mayUse(p, s, has)) return 'locked';
  return enabled.includes(p.id) ? 'ready' : 'off';
}

// A handoff summary passes figures and product names, never a customer's phone number (design 82 rule). Names
// the model saw in this turn's tool answers are taken out too; the brief tells the model never to write them.
const PHONE_RE = /(?:\+?62|0)[\d\s.-]{7,15}\d/g;
export const MAX_SUMMARY_CHARS = 600;

export function cleanSummary(
  text: string,
  customerNames: Iterable<string>,
): string {
  let out = text.replace(PHONE_RE, '[nomor]');
  for (const name of customerNames) {
    const n = name.trim();
    if (n.length < 3) continue;
    out = out.split(n).join('[pelanggan]');
  }
  return out.slice(0, MAX_SUMMARY_CHARS).trim();
}

/** Customer names in a tool answer (kasbon rows and customer lists), so a summary can leave them out. */
export function customerNamesIn(value: unknown, into: Set<string>): void {
  if (Array.isArray(value)) {
    for (const v of value) customerNamesIn(v, into);
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (
      typeof v === 'string' &&
      (k === 'customerName' || k === 'memberName' || k === 'customer')
    )
      into.add(v);
    else if (v && typeof v === 'object') customerNamesIn(v, into);
  }
}
