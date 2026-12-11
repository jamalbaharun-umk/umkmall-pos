import { describe, expect, it } from 'vitest'
import { isEmptyOrderReport, ojolTotal, shownRows, type OrderTypeReport } from './-jenis-pesanan'

const report = (rows: [string, number, number][]): OrderTypeReport => ({
  from: '2026-12-01',
  to: '2026-12-11',
  totals: { sales: rows.reduce((t, r) => t + r[1], 0), revenue: rows.reduce((t, r) => t + r[2], 0) },
  rows: rows.map(([kind, sales, revenue]) => ({ kind, label: kind, ojol: ['gofood', 'grabfood', 'shopeefood'].includes(kind), sales, revenue })),
})

describe('order type report', () => {
  it('is empty when only sales without an order type exist', () => {
    expect(isEmptyOrderReport(report([['dine_in', 0, 0], ['gofood', 0, 0], ['unset', 12, 300000]]))).toBe(true)
    expect(isEmptyOrderReport(report([['takeaway', 1, 15000], ['unset', 12, 300000]]))).toBe(false)
  })
  it('shows only kinds with sales and adds the ojol apps together', () => {
    const r = report([['dine_in', 3, 45000], ['takeaway', 0, 0], ['gofood', 2, 36000], ['grabfood', 1, 18000], ['shopeefood', 0, 0], ['unset', 0, 0]])
    expect(shownRows(r).map((x) => x.kind)).toEqual(['dine_in', 'gofood', 'grabfood'])
    expect(ojolTotal(r)).toEqual({ sales: 3, revenue: 54000 })
  })
})
