import { describe, expect, it } from 'vitest'
import { draftBody, draftIdOf, draftKey, purchaseLabel, groupTotal, parseCount, supplierMessage, tooMany, unitLabel, type RestockRow } from './-restock'

const row = (over: Partial<RestockRow> = {}): RestockRow => ({
  productId: 'p1',
  name: 'Gula 1 kg',
  sku: 'G1',
  unit: 'PCS',
  onHand: 0,
  threshold: 5,
  usedWeek: 3,
  status: 'out',
  supplierId: 's1',
  buyUnit: null,
  suggestedCount: 8,
  suggestedBaseQty: 8,
  lastPrice: 15_000,
  priceSource: 'purchase',
  estimate: 120_000,
  cheaper: null,
  ...over,
})

describe('Daftar belanja logic (G1a)', () => {
  it('reads whole counts only', () => {
    expect(parseCount(' 12 ')).toBe(12)
    expect(parseCount('0')).toBe(0)
    expect(parseCount('1,5')).toBeNull()
    expect(parseCount('-1')).toBeNull()
    expect(parseCount('12345')).toBeNull()
    expect(parseCount('')).toBeNull()
  })

  it('asks to check a count far above the suggestion', () => {
    expect(tooMany(9, 8)).toBe(false)
    expect(tooMany(16, 8)).toBe(false)
    expect(tooMany(17, 8)).toBe(true)
    expect(tooMany(6, 1)).toBe(false)
    expect(tooMany(7, 1)).toBe(true)
  })

  it('names the pack size so the supplier knows what a dus holds', () => {
    expect(unitLabel(row({ buyUnit: { id: 'u', name: 'Dus', qty: 12 } }))).toBe('dus isi 12')
    expect(unitLabel(row())).toBe('pcs')
  })

  it('writes the message with names and counts only, skipping zero lines, with the note', () => {
    const msg = supplierMessage(
      'Grosir Sinar Jaya',
      [
        { row: row({ buyUnit: { id: 'u', name: 'Dus', qty: 12 } }), count: 2 },
        { row: row({ productId: 'p2', name: 'Beras 5 kg', unit: 'karung' }), count: 0 },
        { row: row({ productId: 'p3', name: 'Kopi', unit: 'renceng' }), count: 3 },
      ],
      'Antar hari Kamis ya',
    )
    expect(msg).toBe(
      [
        'Halo Grosir Sinar Jaya, saya mau pesan:',
        '1. Gula 1 kg: 2 dus isi 12',
        '2. Kopi: 3 renceng',
        '',
        'Antar hari Kamis ya',
        '',
        'Mohon kabari total dan jadwal antarnya. Terima kasih.',
      ].join('\n'),
    )
    expect(msg).not.toMatch(/Rp/)
  })

  it('builds the draft per unit, per base unit when the unit is gone, and at Rp0 without a price', () => {
    const body = draftBody(
      's1',
      [
        { row: row({ buyUnit: { id: 'u1', name: 'Dus', qty: 12 }, lastPrice: 180_000 }), count: 2 },
        { row: row({ productId: 'p2', buyUnit: { id: null, name: 'Dus', qty: 12 }, lastPrice: 100_000 }), count: 1 },
        { row: row({ productId: 'p3', lastPrice: null }), count: 4 },
        { row: row({ productId: 'p4' }), count: 0 },
      ],
      '  ',
    )
    expect(body).toEqual({
      supplierId: 's1',
      note: null,
      paymentMethod: null,
      dueDate: null,
      lines: [
        { productId: 'p1', unitId: 'u1', unitCount: 2, unitPrice: 180_000, expiresAt: null },
        { productId: 'p2', qty: 12, unitCost: 8334, expiresAt: null },
        { productId: 'p3', qty: 4, unitCost: 0, expiresAt: null },
      ],
    })
  })

  it('keys a draft by its counts and note, so a change after saving is seen', () => {
    const a = draftKey([{ row: row(), count: 9 }, { row: row({ productId: 'p2' }), count: 0 }], ' antar Kamis ')
    expect(a).toBe(draftKey([{ row: row(), count: 9 }], 'antar Kamis'))
    expect(a).not.toBe(draftKey([{ row: row(), count: 10 }], 'antar Kamis'))
    expect(a).not.toBe(draftKey([{ row: row(), count: 9 }], ''))
  })

  it('reads the saved draft id from act() so the next save updates it (PR 324 review)', () => {
    // First save: createOrder answers the new id inside act()'s `res`.
    const first = draftIdOf({ ok: true, res: { ok: true, id: 'd1' } }, undefined)
    expect(first).toBe('d1')
    // Count changed, saved again: updateOrder answers no id; the screen keeps updating d1, never a new draft.
    expect(draftIdOf({ ok: true, res: { ok: true } }, first)).toBe('d1')
    // A failed save marks nothing as saved.
    expect(draftIdOf({ ok: false, res: { ok: false } }, first)).toBeUndefined()
  })

  it('names a purchase as Pembelian does', () => {
    expect(purchaseLabel(12)).toBe('PB-0012')
    expect(purchaseLabel(null)).toBe('draf')
  })

  it('totals the counts on screen', () => {
    expect(groupTotal([{ row: row(), count: 3 }, { row: row({ lastPrice: null }), count: 9 }])).toBe(45_000)
  })
})
