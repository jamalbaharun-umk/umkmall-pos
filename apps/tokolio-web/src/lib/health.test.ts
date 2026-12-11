import { describe, expect, it } from 'vitest'
import { badKasbon, netProfit, oldStock, overall, recordingDays, salesTrend, shareBps } from './health'

describe('quick health check, same limits as the app', () => {
  it('kasbon: 5% attention, over 10% fix, small books at most attention', () => {
    expect(badKasbon(0, 0)).toBe('not_applicable')
    expect(badKasbon(2_000_000, 0)).toBe('healthy')
    expect(badKasbon(2_000_000, 99_000)).toBe('healthy')
    expect(badKasbon(2_000_000, 100_000)).toBe('attention')
    expect(badKasbon(2_000_000, 200_000)).toBe('attention')
    expect(badKasbon(2_000_000, 201_000)).toBe('fix')
    expect(badKasbon(400_000, 400_000)).toBe('attention')
  })
  it('old stock: 5% attention, over 15% fix, under Rp1.000.000 capped', () => {
    expect(oldStock(10_000_000, 400_000)).toBe('healthy')
    expect(oldStock(10_000_000, 500_000)).toBe('attention')
    expect(oldStock(10_000_000, 1_500_000)).toBe('attention')
    expect(oldStock(10_000_000, 1_600_000)).toBe('fix')
    expect(oldStock(900_000, 900_000)).toBe('attention')
    expect(oldStock(0, 0)).toBe('not_applicable')
  })
  it('recording days: 24 of 30 healthy, 15 attention, 14 fix', () => {
    expect(recordingDays(24)).toBe('healthy')
    expect(recordingDays(23)).toBe('attention')
    expect(recordingDays(15)).toBe('attention')
    expect(recordingDays(14)).toBe('fix')
  })
  it('profit, trend and the overall', () => {
    expect(netProfit(0)).toBe('healthy')
    expect(netProfit(1)).toBe('attention')
    expect(netProfit(3)).toBe('fix')
    expect(salesTrend('down_small')).toBe('attention')
    expect(overall(['healthy', 'not_applicable', 'attention'])).toBe('attention')
    expect(overall(['not_applicable'])).toBe('healthy')
    expect(shareBps(1, 3)).toBe(3_333)
  })
})
