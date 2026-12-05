import { describe, expect, it } from 'vitest'
import {
  cashCorrectionReasonLabel,
  correctionBody,
  correctionErrors,
  correctionFailureTitle,
  correctionLine,
  correctionToast,
  describeCorrectionError,
  difference,
  differenceText,
  needsApprover,
  needsOwnerApprover,
  needsOwnerPin,
  rowAction,
  targetOfRow,
  targetOfStoreRow,
  type CorrectionMark,
  type CorrectionTarget,
} from './-cash-correction'
import { manualEntries } from './-cash-helpers'

const mark = (over: Partial<CorrectionMark> = {}): CorrectionMark => ({
  id: 'c1',
  mode: 'correct',
  reasonCode: 'typo',
  reasonLabel: 'Salah ketik',
  note: null,
  targetLabel: 'Setor ke bank',
  originalAmount: 50_000,
  correctedAmount: 30_000,
  adjustment: 20_000,
  ...over,
})

const out = (amount: number): CorrectionTarget => ({
  type: 'manual_entry',
  id: 'e1',
  direction: 'out',
  amount,
  label: 'Setor ke bank',
  createdAt: '2026-11-30T03:00:00Z',
})

const form = (over: object = {}) => ({ mode: 'cancel' as const, amountText: '', reasonCode: 'typo', note: '', pin: '', ...over })

describe('which rows offer Batalkan or Koreksi', () => {
  it('cancels in an open shift, corrects in a closed one, never twice or for other kinds', () => {
    const row = { kind: 'manual_out', refId: 'm1' }
    expect(rowAction(row, true)).toBe('cancel')
    expect(rowAction(row, false)).toBe('correct')
    expect(rowAction({ kind: 'collector_deposit', refId: 'd1' }, false)).toBe('correct')
    expect(rowAction({ ...row, correction: mark() }, true)).toBeNull()
    expect(rowAction({ kind: 'expense', refId: 'x1' }, true)).toBeNull()
    expect(rowAction({ kind: 'cash_correction', refId: 'c1' }, true)).toBeNull()
    expect(rowAction({ kind: 'manual_in', refId: null }, true)).toBeNull()
  })

  it('builds the dialog target from a ledger row or a store cash row', () => {
    const base = { direction: 'in' as const, amount: 40_000, createdAt: '2026-11-30T03:00:00Z' }
    expect(targetOfRow({ ...base, kind: 'collector_deposit', refId: 'd1' })).toMatchObject({
      type: 'collector_deposit',
      id: 'd1',
      label: 'Setoran penagih',
    })
    expect(targetOfRow({ ...base, kind: 'manual_in', refId: 'm1', reasonLabel: 'Tambah modal laci' })).toMatchObject({
      type: 'manual_entry',
      id: 'm1',
      label: 'Tambah modal laci',
    })
    expect(targetOfRow({ ...base, kind: 'expense', refId: 'x' })).toBeNull()
    const store = { kind: 'collector_deposit', refId: 'd1', amount: 40_000, createdAt: base.createdAt }
    expect(targetOfStoreRow({ ...store, action: 'correct' })).toMatchObject({ direction: 'in', id: 'd1' })
    expect(targetOfStoreRow({ ...store, action: null })).toBeNull()
    expect(targetOfStoreRow({ ...store, kind: 'cash_correction', action: 'correct' })).toBeNull()
  })

  it('lists the reversal lines on Kas laci', () => {
    const rows = manualEntries([
      { kind: 'cash_correction', createdAt: '2026-11-30T04:00:00Z' },
      { kind: 'expense', createdAt: '2026-11-30T05:00:00Z' },
    ])
    expect(rows.map((r) => r.kind)).toEqual(['cash_correction'])
  })
})

describe('row labels', () => {
  it('reads the reason, not "Kas lain"; a reversal says why and what happened; an undone entry is tagged', () => {
    expect(correctionLine('Setor ke bank', {})).toEqual({ label: 'Setor ke bank' })
    expect(correctionLine('Koreksi kas', { correctionOf: mark() })).toEqual({ label: 'Setor ke bank (salah ketik, dikoreksi)' })
    expect(correctionLine('Koreksi kas', { correctionOf: mark({ mode: 'cancel' }) }).label).toBe(
      'Setor ke bank (salah ketik, dibatalkan)',
    )
    expect(correctionLine('Setor ke bank', { correction: mark({ mode: 'cancel' }) })).toEqual({
      label: 'Setor ke bank',
      tag: 'Dibatalkan',
      detail: 'Dibatalkan (salah ketik)',
    })
    // F4-04: a corrected row says what it became and why.
    expect(correctionLine('Setor ke bank', { correction: mark() }).detail).toBe('Dikoreksi jadi Rp30.000 (salah ketik)')
    expect(correctionLine('Setor ke bank', { correction: mark() }).tag).toBe('Dikoreksi')
    expect(cashCorrectionReasonLabel('not_happened')).toBe('Tidak jadi')
    expect(cashCorrectionReasonLabel('unknown')).toBe('Koreksi')
  })
})

describe('the owner PIN threshold', () => {
  it('asks above Rp100.000 of the amount cancelled or the difference corrected, not at exactly Rp100.000', () => {
    expect(needsOwnerPin(out(100_000), 'cancel', 0)).toBe(false)
    expect(needsOwnerPin(out(100_001), 'cancel', 0)).toBe(true)
    expect(needsOwnerPin(out(150_000), 'correct', 40_000)).toBe(false) // a Koreksi has an approver instead
    expect(needsApprover('correct')).toBe(true)
    expect(needsApprover('cancel')).toBe(false)
    // A Koreksi's difference above Rp100.000 is the owner's to approve; exactly Rp100.000 is not.
    expect(needsOwnerApprover(out(150_000), 'correct', 40_000)).toBe(true)
    expect(needsOwnerApprover(out(150_000), 'correct', 50_000)).toBe(false)
    expect(needsOwnerApprover(out(150_000), 'cancel', 0)).toBe(false)
    expect(difference(out(50_000), 'correct', 30_000)).toBe(20_000)
    expect(difference({ direction: 'in', amount: 50_000 }, 'correct', 30_000)).toBe(-20_000)
  })

  it('refuses a corrected amount above Rp100.000.000', () => {
    expect(correctionErrors(form({ mode: 'correct', amountText: '100.000.001', pin: '582047' }), out(150_000)).amount).toMatch(
      /Paling banyak Rp100\.000\.000/,
    )
  })

  it('needs the PIN in the form only when it is needed', () => {
    expect(correctionErrors(form(), out(150_000)).pin).toBeDefined()
    expect(correctionErrors(form({ pin: '582047' }), out(150_000))).toEqual({})
    expect(correctionErrors(form(), out(20_000))).toEqual({})
    expect(correctionBody(form({ pin: '582047' }), out(20_000))).toEqual({ reasonCode: 'typo' })
    expect(correctionBody(form({ pin: '582047' }), out(150_000))).toEqual({ reasonCode: 'typo', pin: '582047' })
  })
})

describe('the correction form', () => {
  it('checks the amount, the reason and the note for Lainnya', () => {
    const t = out(50_000)
    expect(correctionErrors(form({ mode: 'correct' }), t).amount).toBeDefined()
    expect(correctionErrors(form({ mode: 'correct', amountText: '50rb' }), t).amount).toBe(
      'Jumlahnya sama dengan yang tercatat',
    )
    expect(correctionErrors(form({ mode: 'correct', amountText: '20,5' }), t).amount).toBeDefined()
    const approved = { approverId: 'boss', pin: '246810' }
    expect(correctionErrors(form({ mode: 'correct', amountText: '30rb', ...approved }), t)).toEqual({})
    expect(correctionErrors(form({ mode: 'correct', amountText: '0', ...approved }), t)).toEqual({})
    // A Koreksi always needs the approver and a 6-digit PIN.
    const bare = correctionErrors(form({ mode: 'correct', amountText: '30rb' }), t)
    expect(bare.approverId).toBeDefined()
    expect(bare.pin).toBeDefined()
    expect(correctionErrors(form({ reasonCode: '' }), t).reasonCode).toBe('Pilih alasan')
    expect(correctionErrors(form({ reasonCode: 'other' }), t).note).toBeDefined()
    expect(
      correctionBody(form({ mode: 'correct', amountText: '30.000', note: ' tombol ', ...approved }), t),
    ).toEqual({
      amount: 30_000,
      reasonCode: 'typo',
      note: 'tombol',
      approverId: 'boss',
      pin: '246810',
    })
  })

  it('says what the correction does', () => {
    expect(differenceText(out(50_000), 30_000)).toBe(
      'Selisih Rp20.000 dicatat hari ini di kas toko. Laporan kasir yang sudah ditutup tidak berubah.',
    )
    expect(differenceText(out(50_000), 0)).toBe('Entri Rp50.000 dibatalkan seluruhnya lewat kas toko.')
    expect(differenceText(out(50_000), 50_000)).toBeUndefined()
  })
})

describe('feedback', () => {
  it('words the toast and the error dialog', () => {
    expect(correctionToast('cancel')).toBe('Entri kas dibatalkan')
    expect(correctionToast('correct')).toBe('Koreksi dicatat')
    expect(correctionFailureTitle('cancel')).toBe('Entri belum bisa dibatalkan')
    const closed = describeCorrectionError(
      { status: 409, code: 'SHIFT_CLOSED', error: 'Sesi kasir entri ini sudah ditutup.' },
      'Entri kas tidak berubah.',
    )
    expect(closed).toMatchObject({ code: 'SHIFT_CLOSED', primary: 'retry' })
    expect(closed.todo).toContain('Koreksi')
    const pin = describeCorrectionError({ status: 422, code: 'OWNER_PIN_REQUIRED', error: 'Perlu PIN pemilik' }, 'x')
    expect(pin).toMatchObject({ code: 'OWNER_PIN_REQUIRED', todo: 'Minta pemilik mengetik PIN-nya, lalu simpan lagi.' })
    expect(describeCorrectionError({ status: 403 }, 'x').code).toBe('403')
  })
})
