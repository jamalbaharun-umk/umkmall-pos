// Pure helpers for "Batalkan" and "Koreksi" of a drawer entry or a collector deposit (UMK-2173). pos-api decides every
// refusal and every figure; these pick the action, check obvious mistakes before sending and word the rows and results.
import { rupiah } from '../../lib/rupiah'
import { readMoney } from '../../lib/money-input'
import { describeError, type ErrorDescription } from '../../lib/describe-error'
import { DRAWER_AMOUNT_TOO_BIG, MAX_DRAWER_CASH } from '../../lib/money-out'

/** The reasons pos-api takes (`CASH_CORRECTION_REASONS`); `other` needs a note. */
export const CASH_CORRECTION_REASONS = [
  { code: 'typo', label: 'Salah ketik' },
  { code: 'duplicate', label: 'Tercatat dua kali' },
  { code: 'not_happened', label: 'Tidak jadi' },
  { code: 'other', label: 'Lainnya' },
] as const

export const cashCorrectionReasonLabel = (code: string) =>
  CASH_CORRECTION_REASONS.find((r) => r.code === code)?.label ?? 'Koreksi'

/** Owner decision: above this amount (or difference) the owner's PIN approves. */
export const OWNER_PIN_ABOVE = 100_000

export type CorrectionMode = 'cancel' | 'correct'
export type CorrectionTargetType = 'manual_entry' | 'collector_deposit'

/** A correction as pos-api marks it on a ledger row (`correction` on the entry, `correctionOf` on its reversal). */
export type CorrectionMark = {
  id: string
  mode: CorrectionMode
  reasonCode: string
  reasonLabel: string
  note: string | null
  targetLabel: string
  originalAmount: number
  correctedAmount: number
  adjustment: number
}

/** What the dialog needs to know about the entry it undoes. */
export type CorrectionTarget = {
  type: CorrectionTargetType
  id: string
  /** Effect on the drawer it went into: `in` for cash put in and for every deposit. */
  direction: 'in' | 'out'
  amount: number
  label: string
  createdAt: string
}

/** The shift ledger kinds a correction can undo, and the table each is in. */
const TARGET_OF_KIND: Record<string, CorrectionTargetType> = {
  manual_in: 'manual_entry',
  manual_out: 'manual_entry',
  collector_deposit: 'collector_deposit',
}

/**
 * The action a shift ledger row offers: none once corrected or for a kind that is not undone here; cancel while the
 * shift is open, correct after it closed (owner decision: a closed shift's figures never change).
 */
export function rowAction(
  e: { kind: string; refId?: string | null; correction?: CorrectionMark | null },
  shiftOpen: boolean,
): CorrectionMode | null {
  if (!e.refId || e.correction || !TARGET_OF_KIND[e.kind]) return null
  return shiftOpen ? 'cancel' : 'correct'
}

/** The dialog's target from a shift ledger row; null for a row that is not undone here. */
export function targetOfRow(e: {
  kind: string
  refId?: string | null
  direction: 'in' | 'out'
  amount: number
  reasonLabel?: string | null
  createdAt: string
}): CorrectionTarget | null {
  const type = TARGET_OF_KIND[e.kind]
  if (!type || !e.refId) return null
  return {
    type,
    id: e.refId,
    direction: e.direction,
    amount: e.amount,
    label: e.reasonLabel ?? (type === 'collector_deposit' ? 'Setoran penagih' : 'Kas laci'),
    createdAt: e.createdAt,
  }
}

/** The dialog's target from a store cash row (GET /store-cash `action`): only a deposit's line offers one. */
export function targetOfStoreRow(e: {
  kind: string
  refId: string | null
  amount: number
  createdAt: string
  action?: CorrectionMode | null
}): CorrectionTarget | null {
  if (e.kind !== 'collector_deposit' || !e.refId || !e.action) return null
  // A deposit put cash INTO a drawer; the dialog speaks from the drawer's side.
  return { type: 'collector_deposit', id: e.refId, direction: 'in', amount: e.amount, label: 'Setoran penagih', createdAt: e.createdAt }
}

const doneWord = (mode: CorrectionMode) => (mode === 'cancel' ? 'dibatalkan' : 'dikoreksi')

/**
 * How a row reads: a reversal line "Setor ke bank (salah ketik, dikoreksi)", a corrected entry its own label with a
 * tag, anything else its label. `base` is the row's label without corrections.
 */
export function correctionLine(
  base: string,
  e: { correction?: CorrectionMark | null; correctionOf?: CorrectionMark | null },
): { label: string; tag?: string; detail?: string } {
  if (e.correctionOf) {
    const c = e.correctionOf
    return { label: `${c.targetLabel} (${c.reasonLabel.toLowerCase()}, ${doneWord(c.mode)})` }
  }
  if (e.correction) {
    const c = e.correction
    // F4-04: the row says what it became and why, not only that it changed.
    const detail =
      c.mode === 'cancel'
        ? `Dibatalkan (${c.reasonLabel.toLowerCase()})`
        : `Dikoreksi jadi ${rupiah(c.correctedAmount)} (${c.reasonLabel.toLowerCase()})`
    return { label: base, tag: c.mode === 'cancel' ? 'Dibatalkan' : 'Dikoreksi', detail }
  }
  return { label: base }
}

/** The signed change a request makes, from the entry's own point of view (its drawer). */
export function difference(t: Pick<CorrectionTarget, 'direction' | 'amount'>, mode: CorrectionMode, corrected: number) {
  const right = mode === 'cancel' ? 0 : corrected
  return t.direction === 'in' ? right - t.amount : t.amount - right
}

/** Whether pos-api will ask for the owner's PIN: the amount cancelled, or the difference corrected, above Rp100.000. */
export function needsOwnerPin(t: Pick<CorrectionTarget, 'direction' | 'amount'>, mode: CorrectionMode, corrected: number) {
  return mode === 'cancel' && Math.abs(difference(t, mode, corrected)) > OWNER_PIN_ABOVE
}

/** Every Koreksi of a closed shift is approved by a second person's PIN (the owner may approve their own). */
export const needsApprover = (mode: CorrectionMode) => mode === 'correct'

/** Whether only the owner may approve a Koreksi: a difference above Rp100.000 (owner ruling 2026-12-05). */
export function needsOwnerApprover(t: Pick<CorrectionTarget, 'direction' | 'amount'>, mode: CorrectionMode, corrected: number) {
  return mode === 'correct' && Math.abs(difference(t, mode, corrected)) > OWNER_PIN_ABOVE
}

/** The line under the amount field: what the correction does, in the cashier's words; undefined until it reads. */
export function differenceText(t: CorrectionTarget, corrected: number): string | undefined {
  if (corrected === t.amount) return undefined
  const d = Math.abs(t.amount - corrected)
  if (corrected === 0) return `Entri ${rupiah(t.amount)} dibatalkan seluruhnya lewat kas toko.`
  return `Selisih ${rupiah(d)} dicatat hari ini di kas toko. Laporan kasir yang sudah ditutup tidak berubah.`
}

export type CorrectionForm = {
  mode: CorrectionMode
  amountText: string
  reasonCode: string
  note: string
  pin: string
  approverId?: string
}
export type CorrectionErrors = Partial<Record<'amount' | 'reasonCode' | 'note' | 'pin' | 'approverId', string>>

/** Checks before sending, in pos-api's words. */
export function correctionErrors(f: CorrectionForm, t: CorrectionTarget): CorrectionErrors {
  const e: CorrectionErrors = {}
  let corrected = 0
  if (f.mode === 'correct') {
    const read = readMoney(f.amountText)
    if (!f.amountText.trim()) e.amount = 'Isi jumlah yang benar (0 bila tidak jadi)'
    else if (!read.ok) e.amount = read.error
    else if (read.value > MAX_DRAWER_CASH) e.amount = DRAWER_AMOUNT_TOO_BIG
    else if (read.value === t.amount) e.amount = 'Jumlahnya sama dengan yang tercatat'
    else corrected = read.value
  }
  if (!f.reasonCode) e.reasonCode = 'Pilih alasan'
  else if (f.reasonCode === 'other' && !f.note.trim()) e.note = 'Catatan wajib diisi untuk alasan Lainnya'
  if (!e.amount && needsOwnerPin(t, f.mode, corrected) && !/^\d{6}$/.test(f.pin)) e.pin = 'Masukkan PIN pemilik (6 angka)'
  if (needsApprover(f.mode)) {
    if (!f.approverId) e.approverId = 'Pilih admin atau pemilik yang menyetujui'
    if (!/^\d{6}$/.test(f.pin)) e.pin = 'Masukkan PIN admin (6 angka)'
  }
  return e
}

/** The request body; the PIN only when it is needed, and it is never kept anywhere. */
export function correctionBody(f: CorrectionForm, t: CorrectionTarget) {
  const read = readMoney(f.amountText)
  const corrected = f.mode === 'correct' && read.ok ? read.value : 0
  return {
    ...(f.mode === 'correct' ? { amount: corrected } : {}),
    reasonCode: f.reasonCode,
    ...(f.note.trim() ? { note: f.note.trim() } : {}),
    ...(needsOwnerPin(t, f.mode, corrected) ? { pin: f.pin } : {}),
    ...(needsApprover(f.mode) ? { approverId: f.approverId, pin: f.pin } : {}),
  }
}

export const correctionToast = (mode: CorrectionMode) => (mode === 'cancel' ? 'Entri kas dibatalkan' : 'Koreksi dicatat')

export const correctionTitle = (mode: CorrectionMode) => (mode === 'cancel' ? 'Batalkan entri' : 'Koreksi entri')

/** The error dialog's title: what did not happen. */
export const correctionFailureTitle = (mode: CorrectionMode) =>
  mode === 'cancel' ? 'Entri belum bisa dibatalkan' : 'Koreksi belum bisa dicatat'

/** pos-api's 409 for a cancel of an entry whose shift has closed: the dialog then offers Koreksi. */
export const SHIFT_CLOSED = 'SHIFT_CLOSED'

/** What to do for each code pos-api answers here (the dialog's "Yang bisa dilakukan"). */
const TODO: Record<string, string> = {
  SHIFT_CLOSED: 'Sesi kasir entri ini sudah ditutup. Tekan Koreksi untuk mencatat jumlah yang benar lewat kas toko.',
  SHIFT_OPEN: 'Batalkan entri ini, lalu catat ulang jumlah yang benar di Kas laci.',
  ALREADY_CORRECTED: 'Muat ulang daftar; entri ini sudah punya koreksi.',
  OWNER_PIN_REQUIRED: 'Minta pemilik mengetik PIN-nya, lalu simpan lagi.',
  APPROVAL_REQUIRED: 'Pilih admin lain atau pemilik, lalu minta mereka mengetik PIN-nya.',
  CASH_CORRECTION_SELF_APPROVAL: 'Pilih admin lain atau pemilik. Kasir tidak boleh menyetujui koreksinya sendiri.',
  DRAWER_INSUFFICIENT: 'Uang di laci tidak cukup. Periksa laci, atau tunggu sampai uangnya ada.',
  STORE_CASH_INSUFFICIENT: 'Kas toko tidak cukup untuk selisih ini. Hubungi pemilik.',
  DEPOSIT_EXCEEDS_OUTSTANDING: 'Isi paling banyak sebesar uang yang masih dipegang penagih.',
}

/**
 * The error dialog's text: the shared wording with pos-api's `code` as the help code, and for the codes of this flow
 * the next step that fits it. SHIFT_CLOSED keeps a main button (the caller makes it "Koreksi").
 */
export function describeCorrectionError(error: unknown, fallback: string): ErrorDescription {
  const d = describeError(error, fallback)
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code !== 'string' || !TODO[code]) return d
  return { ...d, todo: TODO[code], ...(code === SHIFT_CLOSED ? { primary: 'retry' as const } : {}) }
}
