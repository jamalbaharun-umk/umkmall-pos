import { randomInt } from 'node:crypto';

// G2b "Katalog online" (plan 2026-12-15-006): pure rules.

/** An order waits this long for the store; then it is gone (and its row deleted). */
export const ORDER_TTL_HOURS = 24;
/** At most this many orders from one network address to one store in an hour. */
export const ORDERS_PER_ADDRESS_HOUR = 5;
/** At most this many orders reach one store in an hour, from every address together (review of PR 333). */
export const STORE_ORDERS_HOUR = 60;
/** At most this many orders wait at one store at once. */
export const MAX_PENDING_ORDERS = 100;
/** Lines and quantity a buyer may ask for in one order. */
export const MAX_ORDER_LINES = 30;
export const MAX_LINE_QTY = 999;
/** A pending order older than this shows how long it has waited (design 88, K8). */
export const WAIT_NOTICE_MINUTES = 30;

/** Letters and digits that cannot be misread on a phone (no 0/O, 1/I/L). */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function orderCode(): string {
  let c = '';
  for (let i = 0; i < 4; i += 1)
    c += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return c;
}

/** "Toko Sari Makmur" -> "sari-makmur"; a store named only "Toko" -> "toko". 3-41 characters, [a-z0-9-]. */
export function slugOf(name: string): string {
  const words = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  const rest = words[0] === 'toko' && words.length > 1 ? words.slice(1) : words;
  let slug = rest.join('-').slice(0, 36).replace(/-+$/, '');
  if (slug.length < 3) slug = `toko-${slug || 'ku'}`.slice(0, 36);
  return slug;
}

/** A WhatsApp number as wa.me wants it: 0812... and +62812... become 62812...; null when it is not a phone. */
export function waNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const d = raw.replace(/\D/g, '');
  const n = d.startsWith('0') ? `62${d.slice(1)}` : d;
  return /^62\d{8,13}$/.test(n) ? n : null;
}

/** Whole minutes an order has waited, once past WAIT_NOTICE_MINUTES; null before. */
export function waitedMinutes(createdAt: Date, now: Date): number | null {
  const m = Math.floor((now.getTime() - createdAt.getTime()) / 60_000);
  return m >= WAIT_NOTICE_MINUTES ? m : null;
}
