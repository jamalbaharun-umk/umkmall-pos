import { describe, expect, it } from 'vitest'
import { cardLayout, cashDiff, cashierSummary, change, checkRange, costMissingText, dailyCostNote, noExpensesNote, quickRange, REPORTS, soloReport } from './-reports'

describe('change', () => {
  it('rounds the percentage and refuses a zero base', () => {
    expect(change(15_000, 10_000)).toBe(50)
    expect(change(5_000, 10_000)).toBe(-50)
    expect(change(1, 3)).toBe(-67)
    expect(change(100, 0)).toBeNull()
    expect(change(-50, -100)).toBe(50)
  })
})

describe('checkRange (mirrors pos-api DateRange)', () => {
  it('accepts a valid range up to 366 days', () => {
    expect(checkRange('2026-11-01', '2026-11-01')).toEqual({})
    expect(checkRange('2025-11-17', '2026-11-17')).toEqual({})
  })
  it('names each problem on its field, with the server’s words', () => {
    expect(checkRange('', '')).toEqual({ from: 'Tanggal mulai wajib diisi', to: 'Tanggal akhir wajib diisi' })
    expect(checkRange('2026-11-1', '2026-11-02')).toEqual({ from: 'Tanggal mulai harus berformat TTTT-BB-HH' })
    expect(checkRange('2026-02-30', '2026-03-01')).toEqual({ from: 'Tanggal mulai tidak ada di kalender' })
    expect(checkRange('2026-11-10', '2026-11-01')).toEqual({ to: 'Tanggal akhir tidak boleh sebelum tanggal mulai' })
    expect(checkRange('2025-11-16', '2026-11-17')).toEqual({ to: 'Rentang tanggal paling lama 366 hari' })
  })
})

describe('cashDiff', () => {
  it('words the drawer difference like the shift close screen (D16)', () => {
    expect(cashDiff(-500)).toBe('Kurang Rp500')
    expect(cashDiff(2500)).toBe('Lebih Rp2.500')
    expect(cashDiff(0)).toBe('Pas')
  })
})

describe('rounding in reports (UMK-1993)', () => {
  it('is its own total line, apart from revenue and profit, on sales, products and shift reports', () => {
    for (const k of ['penjualan', 'produk', 'shift']) {
      const keys = REPORTS[k].totals.map((t) => t.key)
      expect(keys).toContain('rounding')
      expect(REPORTS[k].totals.find((t) => t.key === 'rounding')).toMatchObject({ label: 'Pembulatan', money: true })
    }
    expect(REPORTS.pembelian.totals.map((t) => t.key)).not.toContain('rounding')
  })
  it('shows rounding per shift row', () => {
    expect(REPORTS.shift.columns.find((c) => c.key === 'rounding')).toMatchObject({ label: 'Pembulatan', money: true })
  })
})

describe('Laporan kasir columns (UMK-2088)', () => {
  it('shows the drawer in and out columns the checklist and the CSV have', () => {
    const keys = REPORTS.shift.columns.map((c) => c.key)
    expect(keys).toEqual(expect.arrayContaining(['receivablePayments', 'cashIn', 'cashOut']))
    expect(keys.indexOf('cashOut')).toBeLessThan(keys.indexOf('expectedCash'))
  })

  it('product report: Total penjualan is the sum of net rows, the discount is the order one', () => {
    const labels = Object.fromEntries(REPORTS.produk.totals.map((t) => [t.key, t.label]))
    expect(labels.netSales).toBe('Total penjualan')
    expect(labels.orderDiscount).toBe('Diskon pesanan')
    expect(labels.grossSales).toBeUndefined()
    expect(REPORTS.penjualan.totals.find((t) => t.key === 'grossSales')?.label).toBe('Total sebelum diskon')
  })
})

describe('costMissingText (UMK-2130)', () => {
  it('warns only when products were sold without a cost', () => {
    expect(costMissingText(0)).toBeNull()
    expect(costMissingText(3)).toEqual({
      title: 'Modal belum diisi untuk 3 produk',
      body: 'Untung di atas belum lengkap karena penjualan produk tanpa modal dihitung modalnya Rp0.',
    })
  })
})

describe('soloReport', () => {
  const owner = [{ cashier: 'Pemilik' }, { cashier: 'Pemilik' }]
  it('drops the Kasir column in solo-owner mode when every row is the owner', () => {
    const def = REPORTS.penjualan
    expect(soloReport(def, false, owner)).toBe(def)
    const solo = soloReport(def, true, owner)
    expect(solo.columns.map((c) => c.key)).not.toContain('cashier')
    expect(solo.columns).toHaveLength(def.columns.length - 1)
    expect(soloReport(REPORTS.shift, true, owner).columns.map((c) => c.key)).not.toContain('cashier')
  })
  it('keeps it when another cashier is in the rows, and leaves reports without it alone', () => {
    expect(soloReport(REPORTS.penjualan, true, [...owner, { cashier: 'Rina' }])).toBe(REPORTS.penjualan)
    expect(soloReport(REPORTS.produk, true, owner)).toBe(REPORTS.produk)
  })
})

describe('cashierSummary (design 58)', () => {
  it('groups shifts by who ran them, shortest drawer first, then the surplus, then the ones with no difference, and leaves an uncounted shift out of the difference', () => {
    const rows = [
      { cashier: 'Dina', cashierId: 's1', difference: 0 },
      { cashier: 'Dani', cashierId: 's2', difference: -12_500 },
      { cashier: 'Dina', cashierId: 's1', difference: null },
      { cashier: 'Dani', cashierId: 's3', difference: 500 },
    ]
    expect(cashierSummary(rows)).toEqual([
      { id: 's2', name: 'Dani', shifts: 1, counted: 1, difference: -12_500, short: -12_500, over: 0 },
      { id: 's3', name: 'Dani', shifts: 1, counted: 1, difference: 500, short: 0, over: 500 },
      { id: 's1', name: 'Dina', shifts: 2, counted: 1, difference: 0, short: 0, over: 0 },
    ])
  })

  it('falls back to the name when pos-api sends no cashier id', () => {
    expect(cashierSummary([{ cashier: 'Pemilik', difference: -300 }, { cashier: 'Pemilik', difference: 100 }])).toEqual([
      { id: 'name:Pemilik', name: 'Pemilik', shifts: 2, counted: 2, difference: -200, short: -300, over: 100 },
    ])
  })

  it('keeps a shortage and a surplus apart, and puts the larger shortage first even when it nets out', () => {
    const rows = [
      { cashier: 'Dani', cashierId: 'a', difference: -500 },
      { cashier: 'Dani', cashierId: 'a', difference: 500 },
      { cashier: 'Dina', cashierId: 'b', difference: -200 },
    ]
    expect(cashierSummary(rows).map((p) => [p.name, p.difference, p.short, p.over])).toEqual([
      ['Dani', 0, -500, 500],
      ['Dina', -200, -200, 0],
    ])
  })
})

describe('quickRange (design 59)', () => {
  const now = Date.parse('2026-12-02T05:00:00Z') // 12:00 WIB, Wednesday
  it('gives store days for the ready-made ranges', () => {
    expect(quickRange('today', now)).toEqual({ from: '2026-12-02', to: '2026-12-02' })
    expect(quickRange('yesterday', now)).toEqual({ from: '2026-12-01', to: '2026-12-01' })
    expect(quickRange('week', now)).toEqual({ from: '2026-11-26', to: '2026-12-02' })
    expect(quickRange('month', now)).toEqual({ from: '2026-12-01', to: '2026-12-02' })
  })
  it('uses the store day, not the UTC day, after 17:00 UTC', () => {
    expect(quickRange('today', Date.parse('2026-12-01T18:00:00Z')).to).toBe('2026-12-02')
  })
  it("follows the store's timezone: Makassar (WITA) and Jayapura (WIT) are ahead of WIB, Jakarta is not", () => {
    const at = Date.parse('2026-12-01T16:30:00Z') // 23:30 WIB, 00:30 WITA on the 2nd, 01:30 WIT on the 2nd
    expect(quickRange('today', at).to).toBe('2026-12-01')
    expect(quickRange('today', at, 'Asia/Makassar')).toEqual({ from: '2026-12-02', to: '2026-12-02' })
    expect(quickRange('yesterday', at, 'Asia/Jayapura')).toEqual({ from: '2026-12-01', to: '2026-12-01' })
    expect(quickRange('month', at, 'Asia/Makassar').from).toBe('2026-12-01')
  })
  it('crosses a month edge in the store zone and survives an unknown zone', () => {
    const at = Date.parse('2026-11-30T16:30:00Z')
    expect(quickRange('today', at, 'Asia/Makassar')).toEqual({ from: '2026-12-01', to: '2026-12-01' })
    expect(quickRange('week', at, 'Asia/Makassar')).toEqual({ from: '2026-11-25', to: '2026-12-01' })
    expect(quickRange('today', at, 'Not/AZone')).toEqual(quickRange('today', at))
  })
})

describe('cardLayout (design 58 phone cards)', () => {
  const keys = (cs: { key: string }[]) => cs.map((c) => c.key)

  it('every report puts its title and facts on the card and every other column under Rincian, once', () => {
    for (const def of Object.values(REPORTS)) {
      const l = cardLayout(def)
      expect(l.title).not.toBeNull()
      expect(l.facts.length).toBeGreaterThanOrEqual(2)
      const all = [l.title!, ...l.subtitle, ...l.facts, ...(l.badge ? [l.badge] : []), ...l.more]
      expect(keys(all).sort()).toEqual(keys(def.columns).sort())
    }
  })

  it('a shift card shows the difference as its badge, and solo mode titles it by the opening time', () => {
    const l = cardLayout(REPORTS.shift)
    expect([l.title?.key, keys(l.subtitle), keys(l.facts), l.badge?.key]).toEqual(['cashier', ['openedAt'], ['revenue', 'salesCount'], 'difference'])
    const solo = cardLayout({ ...REPORTS.shift, columns: REPORTS.shift.columns.filter((c) => c.key !== 'cashier') })
    expect([solo.title?.key, keys(solo.subtitle)]).toEqual(['openedAt', []])
  })
})

describe('noExpensesNote (UMK-2161)', () => {
  it('speaks only when no expense is recorded', () => {
    expect(noExpensesNote(0)).toBe('Belum ada biaya yang dicatat')
    expect(noExpensesNote(1)).toBeUndefined()
  })
})

describe('dailyCostNote (a7-06)', () => {
  it('explains a day whose costs swing the profit, and only for one day with costs', () => {
    expect(dailyCostNote('today', 300_000)).toMatch(/Bulan ini/)
    expect(dailyCostNote('today', 0)).toBeUndefined()
    expect(dailyCostNote('month', 300_000)).toBeUndefined()
    expect(dailyCostNote('week', 300_000)).toBeUndefined()
  })
})
