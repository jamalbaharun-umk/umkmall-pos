// Client-side checks for the U7 forms. They mirror pos-api's zod rules (common/validation.ts) so a person sees
// the same Indonesian message before submitting; the server still validates and its field errors win.

export type Values = Record<string, string>
export type Errors = Record<string, string>

export type Field = {
  name: string
  label: string
  /** `yesno`: a two-option select whose values are 'true' and 'false', sent as a boolean (a6-18). */
  type?: 'text' | 'number' | 'date' | 'phone' | 'yesno'
  options?: { label: string; value: string }[]
  optional?: boolean
  placeholder?: string
  max?: number
  noSpaces?: boolean
  /** UMK-1991: the field exists only while this holds (the gateway method of an online payment method). */
  showWhen?: (values: Values) => boolean
  /** The value a new form starts with (else a select's first option, else empty). */
  initial?: string
  /** A blank number is sent as null (clears the stored value, e.g. "Batas utang (boleh kosong)"), not left out. */
  blankIsNull?: boolean
  /** F9-04: a blank number is sent as this value (a voucher's blank quota = no limit). */
  blankAs?: number
  /** How a stored value opens in the edit form, when not as-is (an unlimited quota opens blank). */
  shownAs?: (stored: unknown) => string
  /** One plain line under the field, saying what to type. */
  hint?: string
  /** Shows the hint only while this holds (default: always). */
  hintWhen?: (values: Values) => boolean
  /** Extra rule across fields (percentage ≤ 100, dates ordered): a message, or undefined when fine. */
  check?: (value: string, values: Values) => string | undefined
}

/** "10.000" or "10000" → 10000; anything else (decimals, letters) → NaN. */
export function parseRupiah(raw: string): number {
  const v = raw.trim()
  if (!/^\d{1,3}(\.\d{3})+$|^\d+$/.test(v)) return Number.NaN
  return Number(v.replace(/\./g, ''))
}

const isRealDate = (d: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false
  const t = Date.parse(`${d}T00:00:00Z`)
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(d)
}

export const isPhone = (p: string) => {
  const digits = p.replace(/\D/g, '').length
  return /^\+?[0-9][0-9 -]{6,18}[0-9]$/.test(p.trim()) && digits >= 8 && digits <= 15
}

/** The fields that apply to these values: a hidden field is neither checked nor sent. */
export const visibleFields = (fields: Field[], values: Values) => fields.filter((f) => !f.showWhen || f.showWhen(values))

/** Field → message for every rule the value breaks (first rule per field). */
export function checkFields(fields: Field[], values: Values): Errors {
  const errors: Errors = {}
  for (const f of visibleFields(fields, values)) {
    const v = (values[f.name] ?? '').trim()
    const fail = (m: string) => (errors[f.name] ??= m)
    if (!v) {
      if (!f.optional) fail('Wajib diisi')
      continue
    }
    if (f.max && v.length > f.max) fail(`Maksimal ${f.max} karakter`)
    if (f.noSpaces && /\s/.test(v)) fail('Kode tanpa spasi')
    if (f.type === 'number' && v.startsWith('-')) fail('Tidak boleh negatif')
    if (f.type === 'number' && Number.isNaN(parseRupiah(v))) fail('Harus bilangan bulat')
    if (f.type === 'date' && !isRealDate(v)) fail('Tanggal tidak valid')
    if (f.type === 'phone' && !isPhone(v)) fail('Nomor telepon tidak valid')
    const extra = f.check?.(v, values)
    if (extra) fail(extra)
  }
  return errors
}

/** Form strings → API body: numbers parsed, blank optional fields sent as null (numbers omitted). */
export function toBody(fields: Field[], values: Values) {
  return Object.fromEntries(
    visibleFields(fields, values).flatMap((f): [string, unknown][] => {
      const raw = (values[f.name] ?? '').trim()
      if (f.type === 'number' && raw === '' && f.blankAs !== undefined) return [[f.name, f.blankAs]]
      if (f.type === 'number') return raw === '' ? (f.blankIsNull ? [[f.name, null]] : []) : [[f.name, parseRupiah(raw)]]
      if (f.type === 'yesno') return [[f.name, raw === 'true']]
      return [[f.name, raw === '' && f.optional ? null : raw]]
    }),
  )
}

// ---- Dates (QA: a receivable showed "3 Des" in the list and "2 Des" on its page) ----

const DAY_FORMAT = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/**
 * A calendar date from pos-api ('YYYY-MM-DD': due date, voucher dates) shown as-is: no timezone conversion, so the
 * server render (any TZ) and the browser always print the same day.
 */
export function formatDay(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!m) return day
  return DAY_FORMAT.format(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))))
}

// shortcut: the store timezone is pos-api's report setting (default Asia/Jakarta); screens pin Asia/Jakarta until the
// web loads that setting. Pinning it (instead of the runtime's TZ) keeps server render and browser in agreement.
const STORE_TZ = 'Asia/Jakarta'
const MOMENT_DAY = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: STORE_TZ })

/** A moment from pos-api (ISO timestamp: sale time, payment time) shown as its day in the store's timezone. */
export function formatMomentDay(iso: string): string {
  const t = Date.parse(iso)
  return Number.isNaN(t) ? iso : MOMENT_DAY.format(new Date(t))
}
