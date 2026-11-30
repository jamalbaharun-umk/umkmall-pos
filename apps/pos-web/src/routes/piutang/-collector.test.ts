import { describe, expect, it } from 'vitest'
import type { ReceivableSummary } from '../pelanggan/-api'
import { collectorRows } from './-collector-rows'

const row = (id: string, name: string, overdueDays: number, dueDate: string, rest = 1000) =>
  ({ id, memberName: name, overdueDays, dueDate, rest }) as ReceivableSummary

describe('collectorRows', () => {
  it('puts the most overdue first, then the earliest due date, and drops what is paid', () => {
    const out = collectorRows([
      row('a', 'Bu Rina', 0, '2026-12-10'),
      row('b', 'Bu Siti', 41, '2026-10-20'),
      row('c', 'Pak Joko', 3, '2026-11-27'),
      row('d', 'Bu Rina', 0, '2026-12-05'),
      row('e', 'Lunas', 9, '2026-11-20', 0),
    ])
    expect(out.map((r) => r.id)).toEqual(['b', 'c', 'd', 'a'])
  })
})
