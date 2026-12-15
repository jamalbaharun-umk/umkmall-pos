import { describe, expect, it } from 'vitest'
import { NAV } from '../../nav'
import { ALREADY, alreadyFor } from './-already'

describe('Sudah bisa di Tokolio (G5b)', () => {
  it('points every card at a screen in the navigation with the same permission', () => {
    const entries = NAV.flatMap((g) => g.items)
    for (const a of ALREADY) {
      const entry = entries.find((e) => e.to === a.to)
      expect(entry, a.key).toBeDefined()
      expect(entry?.permission, a.key).toBe(a.permission)
    }
  })

  it('leaves out the cards whose screen this person cannot open', () => {
    expect(alreadyFor(() => true)).toHaveLength(ALREADY.length)
    const cashier = alreadyFor((p) => p === 'sales.create').map((a) => a.key)
    expect(cashier).toContain('barcode')
    expect(cashier).not.toContain('rapor')
  })

  it('keeps every card short and free of em dashes', () => {
    for (const a of ALREADY) {
      expect(a.text.length, a.key).toBeLessThanOrEqual(130)
      expect(`${a.title}${a.text}`).not.toContain('—')
    }
  })
})
