import { describe, expect, it } from 'vitest'
import { barScale, barWidth, isEmptyReport, periodRange, salesText, unsetShare, type BuyerSourceReport } from './-asal-pembeli'

describe('Omzet per asal pembeli (V3-08)', () => {
  it('reads this month up to today and the whole of last month', () => {
    expect(periodRange('this_month', '2026-12-03')).toEqual({ from: '2026-12-01', to: '2026-12-03' })
    expect(periodRange('last_month', '2026-12-03')).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(periodRange('last_month', '2027-01-15')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(periodRange('last_month', '2028-03-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
  })

  it('is empty when no sale carries a source', () => {
    const r = (withSource: number): BuyerSourceReport => ({
      from: '2026-12-01',
      to: '2026-12-03',
      totals: { sales: 3, revenue: 30_000, withSource },
      rows: [],
    })
    expect(isEmptyReport(r(0))).toBe(true)
    expect(isEmptyReport(r(1))).toBe(false)
  })

  it('draws bars from zero and keeps a small one visible', () => {
    expect(barWidth(0, 100)).toBe(0)
    expect(barWidth(50, 100)).toBe(50)
    expect(barWidth(1, 1_000_000)).toBe(2)
    expect(barWidth(10, 0)).toBe(0)
    // g68-05: scaled to the largest chosen source; "Tidak diisi" is cut at full width.
    const rows = [
      { source: 'tiktok', label: 'TikTok', sales: 1, revenue: 20_000 },
      { source: 'instagram', label: 'Instagram', sales: 1, revenue: 5_000 },
      { source: 'unset', label: 'Tidak diisi', sales: 154, revenue: 1_513_500 },
    ]
    expect(barScale(rows)).toBe(20_000)
    expect(rows.map((x) => barWidth(x.revenue, barScale(rows)))).toEqual([100, 25, 100])
    expect(barScale([{ source: 'unset', label: 'Tidak diisi', sales: 1, revenue: 9 }])).toBe(9)
  })

  it('says the count in full where there is room', () => {
    expect(salesText(58, false)).toBe('58 penjualan')
    expect(salesText(58, true)).toBe('58')
  })

  it('words the "Tidak diisi" share instead of a cut bar (g68b-04)', () => {
    expect(unsetShare(1_560_000, 2_000_000)).toBe('78% dari omzet')
    expect(unsetShare(1, 1_000)).toBe('kurang dari 1% dari omzet')
    expect(unsetShare(0, 0)).toBe('0% dari omzet')
  })
})
