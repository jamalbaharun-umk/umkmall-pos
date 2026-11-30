import { describe, expect, it } from 'vitest'
import { clockOf, lastText, todayText } from './-asisten'

describe('Asisten UMKMall words', () => {
  it('counts today, and says so when nothing happened', () => {
    expect(todayText(0)).toBe('Belum ada aksi asisten hari ini.')
    expect(todayText(3)).toBe('Hari ini 3 aksi')
  })

  it('reads the clock in the store timezone', () => {
    expect(clockOf('2026-11-30T07:05:00Z', 'Asia/Jakarta')).toBe('14.05')
    expect(clockOf('2026-11-30T07:05:00Z', 'Asia/Jayapura')).toBe('16.05')
    expect(clockOf('nope', 'Asia/Jakarta')).toBe('-')
  })

  it('names the latest action and its target', () => {
    const at = '2026-11-30T07:05:00Z'
    expect(lastText({ occurredAt: at, event: 'agent_sale', target: { type: 'sale', id: 'x', label: '#12' } }, 'Asia/Jakarta')).toBe(
      'Terakhir 14.05 · Catat penjualan #12',
    )
    expect(lastText({ occurredAt: at, event: 'agent_stock_in', target: null }, 'Asia/Jakarta')).toBe('Terakhir 14.05 · Catat stok masuk')
  })
})
