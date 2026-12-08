import { describe, expect, it } from 'vitest'
import {
  countLine,
  headline,
  historyLength,
  historyText,
  metricText,
  pct,
  periodOf,
  periodText,
  productMargin,
  type Health,
  type HealthMetric,
} from './business-health'

const metric = (key: HealthMetric['key'], status: HealthMetric['status'], valueBps: number | null): HealthMetric => ({
  key,
  label: { bad_kasbon: 'Kasbon macet', old_stock: 'Stok lama tidak laku', net_profit: 'Untung setelah biaya toko', margin: 'Untung per Rp100 jualan', sales_trend: 'Hasil jualan', recording_days: 'Hari mencatat jualan', record_completeness: 'Harga modal terisi' }[key],
  status,
  statusLabel: status,
  basis: key === 'bad_kasbon' ? 'official' : 'pos',
  valueBps,
})

const health = (metrics: HealthMetric[]): Health =>
  ({
    today: '2026-12-08',
    metrics,
    history: { firstSaleDay: '2026-10-29', days: 41, enough: false, daysUntilEnough: 49, sixMonths: false },
    totals: { revenue: 38_400_000, grossProfit: 9_216_000, netProfit: 3_840_000, marginBps: 2400 },
    basis: { statusMonths: 12, lastThree: [{ month: '2026-09', netProfit: 1 }, { month: '2026-10', netProfit: -5 }, { month: '2026-11', netProfit: 2 }], recentRevenue: 1, previousRevenue: 1 },
    margin: { recentBps: 2400, averageBps: 2600 },
    stock: { value: 9_100_000, items: 20, oldValue: 819_000, oldProducts: 4, oldDays: 180, aging: [], daysOfStock: 34 },
    kasbon: { remaining: 4_200_000, openCount: 9, late: 2_380_000, lateCount: 7, bad: 1_260_000, badCount: 3, badDays: 90, averageDaysToPay: 21, settledCount: 4, buckets: { current: 0, late1To90: 0, late91To120: 0, late121To180: 0, lateOver180: 0 } },
    recording: { days: 130, openDays: 157, windowDays: 90, closedWeekdays: [7] },
  }) as unknown as Health

describe('business health wording (design 72)', () => {
  it('leads with the worst measure in everyday words', () => {
    const h = health([metric('bad_kasbon', 'fix', 3000), metric('old_stock', 'attention', 900), metric('margin', 'healthy', 200)])
    expect(headline(h, '6')).toBe('Kasbon macet 30% dari sisa kasbon. 3 kasbon telat lebih dari 90 hari, total Rp1.260.000.')
    expect(countLine(h.metrics)).toBe('1 perlu diperbaiki, 1 perlu perhatian, 1 sehat')
  })

  it('all judged measures healthy, and an unused one is named', () => {
    const h = health([metric('bad_kasbon', 'not_applicable', null), metric('margin', 'healthy', 0)])
    expect(headline(h, '6')).toBe('Semua ukuran yang dinilai sehat.')
    expect(countLine(h.metrics)).toBe('1 sehat, 1 tidak dipakai')
    expect(metricText(h.metrics[0], h, '6').detail).toContain('tidak punya kasbon')
  })

  it('says each measure as the design does', () => {
    const h = health([])
    expect(metricText(metric('old_stock', 'attention', 900), h, '6')).toEqual({
      value: '9% dari nilai stok',
      detail: 'Stok senilai Rp819.000 tidak laku 180 hari.',
    })
    expect(metricText(metric('margin', 'healthy', 200), h, '6')).toEqual({
      value: 'Untung Rp24 dari tiap Rp100',
      detail: 'Turun Rp2 dibanding rata-rata 12 bulan toko Anda.',
    })
    expect(metricText(metric('sales_trend', 'healthy', 1200), h, '6')).toEqual({
      value: 'Rp38.400.000 dalam 6 bulan',
      detail: 'Hasil jualan 3 bulan terakhir naik 12% dari 3 bulan sebelumnya.',
    })
    expect(metricText(metric('net_profit', 'attention', null), h, 'all')).toEqual({
      value: 'Rugi 1 dari 3 bulan terakhir',
      detail: 'Untung setelah biaya toko Rp3.840.000 sejak mulai pakai.',
    })
    expect(metricText(metric('recording_days', 'healthy', 8300), h, '6').value).toBe('83% hari buka ada jualan')
    expect(metricText(metric('record_completeness', 'healthy', 10000), h, '6')).toEqual({
      value: '100% jualan punya harga modal',
      detail: 'Semua barang terjual punya harga modal.',
    })
  })

  it('history, period and product words', () => {
    expect(historyText(health([]).history)).toBe('Toko baru mulai mencatat 41 hari lalu. Tersisa 49 hari lagi.')
    expect(historyLength('2026-05-27', '2026-12-08')).toBe('6 bulan 11 hari')
    expect(historyLength('2026-06-08', '2026-12-08')).toBe('6 bulan')
    expect(historyLength('2026-12-01', '2026-12-08')).toBe('8 hari')
    expect(periodText('6', '2026-11-30')).toBe('6 bulan terakhir, sampai 30 Nov 2026')
    expect(periodText('all', '2026-11-30')).toBe('Sejak mulai pakai, sampai 30 Nov 2026')
    expect(periodOf('12')).toBe('12')
    expect(periodOf('7')).toBe('6')
    expect(pct(28)).toBe('kurang dari 1%')
    expect(pct(0)).toBe('0%')
    expect(productMargin(3800)).toBe('Rp38')
    expect(productMargin(-400)).toBe('Rugi Rp4')
    expect(productMargin(null)).toBe('Belum ada')
  })
})
