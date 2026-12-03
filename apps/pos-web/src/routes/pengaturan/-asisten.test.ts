import { describe, expect, it } from 'vitest'
import { clockOf, lastText, linkText, NEVER, READ_TEXT, todayText, WRITE_CAN } from './-asisten'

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

  it('names every write the agent can do and what it never does (design 67)', () => {
    // g67-03 (owner 2026-12-03): Membaca says it sees overdue kasbon, without names.
    expect(READ_TEXT).toMatch(/kasbon jatuh tempo/)
    const can = WRITE_CAN.join(' ').toLowerCase()
    for (const word of ['kategori', 'resep', 'foto produk', 'melihat dan menambah pelanggan', 'melihat kasbon', 'voucher baru'])
      expect(can).toContain(word)
    expect(NEVER).toContain('Mengubah voucher yang ada')
    expect([...WRITE_CAN, ...NEVER].join(' ')).not.toMatch(/\u2014/)
  })

  it('says what moves together', () => {
    // g67-11: also true for a store that turned both off.
    expect(linkText(false, false)).toMatch(/Semua saklar mati/)
    expect(linkText(true, false)).toMatch(/PIN pemilik/)
    expect(linkText(true, true)).toMatch(/ikut mematikan Mencatat/)
  })
})
