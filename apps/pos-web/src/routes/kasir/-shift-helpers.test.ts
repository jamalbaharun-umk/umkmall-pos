import { describe, expect, it } from 'vitest'
import { rupiah as realRupiah } from '../../lib/rupiah'
import {
  cashRoute,
  shiftCashier,
  drawerRowText,
  parseWaitingSales,
  sentence,
  waitingSearch,
  cashRouteNotice,
  CLOSE_BLOCKED_HINT,
  directionLabel,
  drawerAddsUp,
  drawerRows,
  entryKindLabel,
  isPendingPaymentRefusal,
  paymentPlace,
  restAfter,
  signedAmount,
  storeKindLabel,
} from './-shift-helpers'

const rupiah = (n: number) => `Rp${n}`

describe('drawerRows', () => {
  const shift = {
    openingCash: 200_000,
    cashSales: 1_340_000,
    salesCount: 12,
    cashSalesCount: 9,
    cashIn: 2_500,
    cashOut: 150_000,
    receivablePayments: 2_500,
    voidRefunds: 30_000,
    expenses: 120_000,
    expenseReversals: 0,
    expectedCash: 1_392_500,
  }

  it('lists opening, sales, each ledger line and the expected cash, and adds up', () => {
    const rows = drawerRows(shift)
    expect(rows.map((r) => r.key)).toEqual(['opening', 'sales', 'receivables', 'expenses', 'voids', 'expected'])
    // R10 g70-08: the count beside "tunai" is of the cash sales (9), not every sale of the shift (12).
    expect(rows.find((r) => r.key === 'sales')?.label).toBe('Penjualan tunai (9 penjualan)')
    expect(drawerAddsUp(rows)).toBe(true)
  })

  it('notes a corrected automatic opening under the opening row', () => {
    const rows = drawerRows({ ...shift, openingCash: 150_000, expectedCash: 1_342_500, openingCashCorrectedFrom: 200_000 })
    expect(rows[0]).toMatchObject({ key: 'opening', amount: 150_000, note: 'Modal dibetulkan dari Rp200.000' })
    expect(drawerAddsUp(rows)).toBe(true)
    expect(drawerRows(shift)[0].note).toBeUndefined()
  })

  it('UMK-1971: a corrected cash kasbon instalment is its own cash-out line, and the rows still add up', () => {
    // The design's closed-shift case in the open drawer: Rp2.500 out (the old cash), Rp3.000 in (the new): +Rp500.
    const rows = drawerRows({
      openingCash: 0,
      cashSales: 0,
      cashIn: 3_000,
      cashOut: 2_500,
      receivablePayments: 3_000,
      receivableReversals: 2_500,
      expectedCash: 500,
    })
    expect(rows.map((r) => [r.key, r.amount])).toEqual([
      ['opening', 0],
      ['sales', 0],
      ['receivables', 3_000],
      ['kasbon-corrections', 2_500],
      ['expected', 500],
    ])
    expect(drawerAddsUp(rows)).toBe(true)
    expect(entryKindLabel('receivable_reversal')).toBe('Koreksi kasbon (uang dikeluarkan)')
    expect(storeKindLabel('receivable_reversal')).toBe('Koreksi kasbon yang dikumpulkan di luar sesi kasir')
    expect(storeKindLabel('receivable_reversal_closed_shift')).toBe('Koreksi kasbon dari sesi kasir yang sudah ditutup')
  })

  it('drops zero ledger lines but keeps opening cash and sales', () => {
    const rows = drawerRows({ openingCash: 0, cashSales: 0, expectedCash: 0 })
    expect(rows.map((r) => r.key)).toEqual(['opening', 'sales', 'expected'])
  })

  it('names supplier payments from the drawer and their reversals (UMK-1970) instead of "lain"', () => {
    const rows = drawerRows({
      openingCash: 2_390_000,
      cashSales: 0,
      cashIn: 200_000,
      cashOut: 1_200_000,
      purchasePayments: 1_200_000,
      purchasePaymentReversals: 200_000,
      expectedCash: 1_390_000,
    })
    expect(rows.map((r) => [r.key, r.amount])).toEqual([
      ['opening', 2_390_000],
      ['sales', 0],
      ['supplier-back', 200_000],
      ['supplier', 1_200_000],
      ['expected', 1_390_000],
    ])
    expect(drawerAddsUp(rows)).toBe(true)
    expect(entryKindLabel('purchase_payment')).toBe('Bayar pemasok dari laci')
  })

  it('names money a supplier handed back into the drawer and its void (UMK-1970) instead of "lain"', () => {
    const rows = drawerRows({
      openingCash: 100_000,
      cashSales: 0,
      cashIn: 30_000,
      cashOut: 10_000,
      purchaseRefunds: 30_000,
      purchaseRefundReversals: 10_000,
      expectedCash: 120_000,
    })
    expect(rows.map((r) => [r.key, r.amount])).toEqual([
      ['opening', 100_000],
      ['sales', 0],
      ['supplier-refund', 30_000],
      ['supplier-refund-back', 10_000],
      ['expected', 120_000],
    ])
    expect(drawerAddsUp(rows)).toBe(true)
    expect(entryKindLabel('purchase_refund')).toBe('Uang retur dari pemasok')
  })

  it('shows cash the named kinds do not explain as "lain" so the rows still add up', () => {
    const rows = drawerRows({ ...shift, cashIn: 12_500, cashOut: 160_000, expectedCash: 1_382_500 + 10_000 })
    expect(rows.find((r) => r.key === 'in-other')?.amount).toBe(10_000)
    expect(rows.find((r) => r.key === 'out-other')?.amount).toBe(10_000)
    expect(drawerAddsUp(rows)).toBe(true)
  })

  it('detects rows that do not add up to the server figure', () => {
    expect(drawerAddsUp(drawerRows({ ...shift, expectedCash: 1 }))).toBe(false)
  })

  it('treats a response without the new fields (older server) as no cash movement', () => {
    const rows = drawerRows({ openingCash: 100, cashSales: 50, expectedCash: 150 })
    expect(drawerAddsUp(rows)).toBe(true)
  })

  it('counts a drawer expense put back as cash in', () => {
    const rows = drawerRows({ openingCash: 100, cashSales: 0, cashIn: 40, expenseReversals: 40, expectedCash: 140 })
    expect(rows.find((r) => r.key === 'reversals')?.amount).toBe(40)
    expect(drawerAddsUp(rows)).toBe(true)
  })
})

describe('ledger entry wording', () => {
  it('names every kind pos-api writes and falls back for an unknown one', () => {
    expect(entryKindLabel('receivable_payment')).toBe('Kasbon dibayar tunai')
    expect(entryKindLabel('void_refund')).toContain('batalkan struk')
    expect(entryKindLabel('expense')).toBe('Pengeluaran dari laci')
    expect(entryKindLabel('expense_reversal')).toBe('Pengeluaran dibatalkan')
    expect(entryKindLabel('something_new')).toBe('Kas lain')
  })

  it('signs the amount by direction', () => {
    expect(signedAmount({ direction: 'in', amount: 2500 }, rupiah)).toBe('+Rp2500')
    expect(signedAmount({ direction: 'out', amount: 30000 }, realRupiah)).toBe('−Rp30.000')
    expect(signedAmount({ direction: 'in', amount: 30000 }, realRupiah)).toBe('+Rp30.000')
    expect(directionLabel('in')).toBe('Kas masuk')
    expect(directionLabel('out')).toBe('Kas keluar')
  })
})

describe('close refusal', () => {
  it('recognises the pending-payment refusal', () => {
    expect(isPendingPaymentRefusal('Masih ada penjualan yang menunggu pembayaran: #12, #13')).toBe(true)
    expect(isPendingPaymentRefusal('Tidak ada shift yang terbuka')).toBe(false)
    expect(CLOSE_BLOCKED_HINT).toContain('Buka tiap penjualan')
  })
})

describe('cashRoute (where a cash kasbon instalment lands)', () => {
  it('open shift takes it, whoever the actor is', () => {
    expect(cashRoute({ isCash: true, hasOpenShift: true, canOpenShift: true }).kind).toBe('shift')
    expect(cashRoute({ isCash: true, hasOpenShift: true, canOpenShift: false }).kind).toBe('shift')
  })
  it('a sales.create holder without a shift must open one', () => {
    expect(cashRoute({ isCash: true, hasOpenShift: false, canOpenShift: true }).kind).toBe('needs-shift')
  })
  it('receivables-only staff collect outside a shift', () => {
    expect(cashRoute({ isCash: true, hasOpenShift: false, canOpenShift: false }).kind).toBe('outside-shift')
  })
  it('debit and wallet need no shift', () => {
    expect(cashRoute({ isCash: false, hasOpenShift: false, canOpenShift: true }).kind).toBe('none')
  })
  it('words each route', () => {
    expect(cashRouteNotice({ kind: 'none' })).toBeUndefined()
    expect(cashRouteNotice({ kind: 'shift' }, '2026-11-24T00:00:00Z', () => '07.00')).toBe(
      'Tunai masuk laci kasir ini (dibuka 07.00).',
    )
    expect(cashRouteNotice({ kind: 'needs-shift' })).toContain('kasir harus dibuka dulu')
    expect(cashRouteNotice({ kind: 'outside-shift' })).toContain('di luar kasir')
  })
})

describe('instalments are never rounded', () => {
  it('subtracts exactly', () => {
    expect(restAfter(6000, 2500)).toBe(3500)
    expect(restAfter(130_536, 130_536)).toBe(0)
    expect(restAfter(3501, 1)).toBe(3500)
  })
})

describe('paymentPlace', () => {
  it('says outside shift, in shift, or no drawer', () => {
    expect(paymentPlace({ collectedOutsideShift: true, shiftId: null }).label).toBe('Ditagih di luar kasir')
    expect(paymentPlace({ collectedOutsideShift: false, shiftId: 's1' }).label).toBe('Masuk laci kasir')
    expect(paymentPlace({ collectedOutsideShift: false, shiftId: null }).label).toBe('Tidak lewat laci')
  })
})

describe('store cash', () => {
  it('labels the kinds', () => {
    expect(storeKindLabel('receivable_payment')).toContain('di luar sesi kasir')
    expect(storeKindLabel('expense_void')).toBe('Pengeluaran laci dibatalkan setelah sesi kasir ditutup')
    expect(storeKindLabel('collector_deposit')).toMatch(/laci kasir/)
    expect(entryKindLabel('collector_deposit')).toBe('Setoran penagih diterima')
    expect(storeKindLabel('x')).toBe('Kas toko lain')
  })
})

describe('the refusal of a close with waiting sales (UMK-2044)', () => {
  const body = {
    message: 'Masih ada penjualan yang menunggu pembayaran: #1, #2',
    code: 'sales_awaiting_payment',
    sales: [
      { id: 'a', holdNumber: 1, amountDue: 5000, paymentMethod: 'QRIS', onlinePayment: true, createdAt: '2026-11-26T03:00:00Z', holdToday: true, holdDayLabel: 'Kam, 26 Nov' },
      { id: 'b', holdNumber: 1, amountDue: 7000, paymentMethod: 'Tunai', onlinePayment: false, createdAt: '2026-11-25T03:00:00Z', holdToday: false },
      { holdNumber: 3, amountDue: 1 },
      { id: 'c', amountDue: 1.5 },
    ],
  }
  it('lists the sales with their hold number, amount and kind; a row without an id or whole rupiah is dropped', () => {
    const r = parseWaitingSales(body)
    expect(r.map((x) => x.id)).toEqual(['a', 'b'])
    expect(r[0]).toMatchObject({ holdNumber: 1, amountDue: 5000, paymentMethod: 'QRIS', onlinePayment: true, holdToday: true, holdDayLabel: 'Kam, 26 Nov' })
    expect(r[1]).toMatchObject({ onlinePayment: false, holdToday: false })
    expect(r[1].holdDayLabel).toBeUndefined()
  })
  it('is empty for any other answer, so only that code ever shows the list', () => {
    expect(parseWaitingSales({ ...body, code: 'something_else' })).toEqual([])
    expect(parseWaitingSales({ message: 'x', sales: body.sales })).toEqual([])
    expect(parseWaitingSales(null)).toEqual([])
    expect(parseWaitingSales({ code: 'sales_awaiting_payment', sales: 'x' })).toEqual([])
  })
  it('links to one sale, or to the list when none is named', () => {
    expect(waitingSearch('abc')).toEqual({ menunggu: 'abc' })
    expect(waitingSearch()).toEqual({ menunggu: 'daftar' })
  })
})

describe('sentence (PR 40 review)', () => {
  it('ends a text with exactly one full stop', () => {
    expect(sentence('Masih ada penjualan menunggu #3')).toBe('Masih ada penjualan menunggu #3.')
    expect(sentence('Masih ada penjualan menunggu #3.')).toBe('Masih ada penjualan menunggu #3.')
    expect(sentence('Masih ada penjualan menunggu.. ')).toBe('Masih ada penjualan menunggu.')
  })
})

describe('shiftCashier (UMK-2088)', () => {
  it("names the cashier from the row, not just 'Staf'", () => {
    expect(shiftCashier({ actorKind: 'cashier', actorName: 'Budi' })).toBe('Budi')
    expect(shiftCashier({ actorKind: 'owner', actorName: 'Pemilik' })).toBe('Pemilik')
  })

  it('falls back to the kind when no name came', () => {
    expect(shiftCashier({ actorKind: 'cashier' })).toBe('Staf')
    expect(shiftCashier({ actorKind: 'owner', actorName: ' ' })).toBe('Pemilik')
  })
})

describe('drawerRowText (UMK-2089)', () => {
  it('prints a taken-out row with the real minus, never a hyphen before Rp', () => {
    expect(drawerRowText({ amount: 8000, sign: '-' }, realRupiah)).toBe('−Rp8.000')
    expect(drawerRowText({ amount: 20000, sign: '-' }, realRupiah)).toBe('−Rp20.000')
  })

  it('keeps + and unsigned rows', () => {
    expect(drawerRowText({ amount: 2500, sign: '+' }, realRupiah)).toBe('+Rp2.500')
    expect(drawerRowText({ amount: 1000, sign: '' }, realRupiah)).toBe('Rp1.000')
  })
})
