// One reader for every rupiah field (UMK-2149, feature 50). Dot groups thousands, comma is the decimal mark, "rb" and
// "jt" are typed shorthands: "20rb" is Rp20.000 and "1,5jt" is Rp1.500.000. Rupiah has no fraction, so "1,5" alone,
// "20.5" and anything that does not come to a whole rupiah are refused, never rounded.

export type MoneyRead = { ok: true; value: number } | { ok: false; error: string }

export const MONEY_HINT = 'contoh 20rb atau 1,5jt'
const ERR_LETTERS = 'Tulis angka saja, atau pakai rb / jt. Contoh: 20rb, 1,5jt, 20.000'
const ERR_FRACTION = 'Rupiah tidak memakai pecahan. Contoh: 20.000 atau 1,5jt'
const ERR_TOO_BIG = 'Jumlahnya terlalu besar'

const UNITS: Record<string, number> = { rb: 1_000, ribu: 1_000, k: 1_000, jt: 1_000_000, juta: 1_000_000 }

/** Whole rupiah the text stands for; `{ ok: true, value: 0 }` for an empty field. */
export function readMoney(text: string): MoneyRead {
  const t = text.trim().toLowerCase().replace(/^rp\.?\s*/, '').replace(/\s+/g, '')
  if (!t) return { ok: true, value: 0 }
  const m = /^(\d[\d.]*)(?:,(\d+))?([a-z]*)$/.exec(t)
  if (!m) return { ok: false, error: ERR_LETTERS }
  const [, whole, decimals = '', unit] = m
  const mult = unit ? UNITS[unit] : 1
  if (!mult) return { ok: false, error: ERR_LETTERS }
  // A comma without rb/jt is a fraction of a rupiah, also "20,000" (someone may mean twenty thousand): refuse it.
  if (decimals && !unit) return { ok: false, error: ERR_FRACTION }
  // A dot is a thousands mark only: "20.000" is fine, "20.5" and "1.5jt" are not (they would be read as 205 and 15).
  if (!/^\d{1,3}(\.\d{3})*$|^\d+$/.test(whole)) return { ok: false, error: ERR_FRACTION }
  const digits = BigInt(whole.replace(/\./g, '') + decimals)
  const scale = 10n ** BigInt(decimals.length)
  const raw = digits * BigInt(mult)
  if (raw % scale !== 0n) return { ok: false, error: ERR_FRACTION }
  const value = raw / scale
  if (value > 999_999_999_999n) return { ok: false, error: ERR_TOO_BIG }
  return { ok: true, value: Number(value) }
}

/** The number to send; 0 when the text is empty or cannot be read, so nothing wrong is ever sent. */
export const moneyValue = (text: string): number => {
  const r = readMoney(text)
  return r.ok ? r.value : 0
}

/** The field's inline error, or undefined when the text reads (or is empty). */
export const moneyTextError = (text: string): string | undefined => {
  const r = readMoney(text)
  return r.ok ? undefined : r.error
}

const WELL_GROUPED = /^\d{1,3}(\.\d{3})*$/
const group = (t: string) => {
  const digits = t.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 12)
  return digits ? Number(digits).toLocaleString('id-ID') : ''
}

/**
 * What the field shows while typing. A plain number is grouped ("45000" -> "45.000"); anything else (a shorthand, a
 * comma, a stray letter) stays exactly as typed so the person sees what they wrote. `previous` is the text before this
 * change: digits typed onto a plain or well grouped number regroup it ("2.000" + "0" -> "20.000"), and deleting from
 * the end regroups too. A typed dot is kept, so "1." and "1.5" stay as typed and `readMoney` refuses "1.5" instead of
 * it turning into 15; "20.5" is refused for the same reason.
 */
export function formatMoneyInput(text: string, previous = ''): string {
  const t = text.replace(/^\s*rp\.?\s*/i, '').slice(0, 24)
  if (!/^[\d.]*$/.test(t)) return t
  if (t === '' || /^\d+$/.test(t) || WELL_GROUPED.test(t)) {
    // Plain digits, or an already well grouped number: group it.
    return group(t)
  }
  const deleting = previous.length > t.length && previous.startsWith(t)
  if (deleting) return group(t)
  const appended = t.startsWith(previous) ? t.slice(previous.length) : ''
  const base = previous === '' || /^\d+$/.test(previous) || WELL_GROUPED.test(previous)
  if (base && appended && /^\d+$/.test(appended)) return group(t)
  return t
}

/** The text with "rb" or "jt" added, when it is a number without a unit yet; otherwise unchanged. */
export function appendUnit(text: string, unit: 'rb' | 'jt'): string {
  const t = text.trim()
  return /^\d[\d.]*(,\d+)?$/.test(t) ? `${t}${unit}` : text
}
