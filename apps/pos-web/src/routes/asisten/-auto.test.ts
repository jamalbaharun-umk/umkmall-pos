import { describe, expect, it } from 'vitest'
import {
  alertLine,
  costText,
  estimateText,
  messageText,
  parseHome,
  parseMessage,
  parseSettings,
  stateText,
  stateTitle,
  weekBars,
  weekLabel,
} from './-auto'

const msg = (over: Record<string, unknown> = {}) => ({
  id: '0b6f7c1e-1111-4222-8333-444455556666',
  kind: 'alerts',
  day: '2026-12-11',
  status: 'ready',
  body: null,
  credits: 1,
  reason: null,
  isNew: true,
  draft: null,
  at: '2026-12-11T00:00:00Z',
  facts: {
    alerts: [
      { kind: 'stock_low', total: 2, rows: [{ name: 'Gula 1 kg', onHand: 0, unit: 'pcs', out: true }] },
      { kind: 'kasbon_due', count: 3, amount: 450000 },
      { kind: 'something_new', x: 1 },
    ],
  },
  ...over,
})

describe('Asisten otomatis (design 81)', () => {
  it('reads a message and drops alert kinds it does not know', () => {
    const m = parseMessage(msg())!
    expect(m.alerts.map((a) => a.kind)).toEqual(['stock_low', 'kasbon_due'])
    expect(parseMessage({ id: 'x', kind: 'chat' })).toBeNull()
    expect(parseMessage(null)).toBeNull()
  })

  it('without the assistant’s words the alerts speak from the rules (the till’s view)', () => {
    const m = parseMessage(msg())!
    expect(messageText(m)).toBe('2 produk stoknya menipis. 3 kasbon jatuh tempo, jumlah Rp450.000.')
    expect(messageText(parseMessage(msg({ body: 'Stok gula habis.' }))!)).toBe('Stok gula habis.')
    expect(alertLine({ kind: 'stock_low', total: 1, rows: [{ name: 'Gula', onHand: 0, unit: 'kg', out: true }] })).toBe(
      'Stok Gula menipis.',
    )
  })

  it('says what a message cost, and nothing when it cost nothing', () => {
    expect(costText({ credits: 2 })).toBe('Memakai 2 kredit')
    expect(costText({ credits: 0 })).toBeNull()
  })

  it('names why a message was not made', () => {
    const quota = { available: 20, free: 20, paid: 0, monthlyCap: 40, autoSpent: 10 }
    const failed = parseMessage(msg({ kind: 'summary', status: 'failed', credits: 0 }))!
    expect(stateTitle(failed)).toBe('Ringkasan pagi belum bisa dibuat')
    expect(stateText(failed, null)).toMatch(/Kredit tidak terpakai/)
    const cap = parseMessage(msg({ kind: 'summary', status: 'paused', reason: 'cap' }))!
    expect(stateTitle(cap)).toBe('Batas otomatis tercapai')
    expect(stateText(cap, { quota })).toBe('Terpakai 10 dari batas 40 kredit otomatis bulan ini. Sisa kuota 20 kredit.')
    const low = parseMessage(msg({ kind: 'summary', status: 'paused', reason: 'quota' }))!
    expect(stateTitle(low)).toBe('Ringkasan pagi dijeda')
    expect(stateText(low, { quota })).toMatch(/20 kredit disisakan untuk tanya jawab/)
  })

  it('estimates the month against the cap', () => {
    const all = { enabled: true, summary: true, alerts: true, promo: true }
    expect(estimateText({ ...all, monthlyCap: 40 })).toBe(
      'Perkiraan paling banyak 70 kredit per bulan. Batas 40, jadi berhenti sekitar tanggal 17. Naikkan batas atau matikan satu jenis.',
    )
    expect(estimateText({ ...all, alerts: false, promo: false, monthlyCap: 40 })).toBe(
      'Perkiraan paling banyak 30 kredit per bulan. Masih di bawah batas 40.',
    )
    expect(estimateText({ ...all, enabled: false, monthlyCap: 40 })).toMatch(/mati/)
  })

  it('draws the week against its best day', () => {
    expect(weekBars([{ sales: 500 }, { sales: 1000 }, { sales: 0 }])).toEqual([50, 100, 0])
    expect(weekBars([{ sales: 0 }])).toEqual([0])
    expect(weekLabel('2026-12-10', 6, 7)).toBe('Kemarin')
    expect(weekLabel('2026-12-09', 5, 7)).toBe('Rabu')
  })

  it('reads the home answer and the settings', () => {
    const h = parseHome({ enabled: true, summaryOn: true, hour: 7, showPrompt: false, newCount: 2, summary: null, alerts: msg(), promo: null, quota: null })!
    expect(h.alerts?.alerts).toHaveLength(2)
    expect(h.quota).toBeNull()
    const s = parseSettings({ enabled: true, summary: true, alerts: false, promo: false, hour: 8, alertKinds: ['stock_low', 'x'], monthlyCap: 40, aiEnabled: true, monthlyEstimate: 30 })!
    expect(s.alertKinds).toEqual(['stock_low'])
  })
})
