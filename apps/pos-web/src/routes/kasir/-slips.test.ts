import { describe, expect, it } from 'vitest'
import type { KitchenTicket } from './-kitchen-ticket'
import { receiptSlip, testSlip, ticketSlip, type SlipReceipt } from './-slips'

const receipt = {
  number: 4,
  createdAt: '2026-12-11T04:04:00Z',
  paidAt: '2026-12-11T04:04:00Z',
  cashier: 'Rina',
  paymentMethod: 'Tunai',
  queueLabel: 'A-014',
  orderType: 'takeaway',
  lines: [
    {
      name: 'Es Kopi Susu',
      qty: 1,
      unit: 'PCS',
      unitQty: 1,
      baseQty: 1,
      unitPrice: 22000,
      lineTotal: 22000,
      normalUnitPrice: 22000,
      appliedTier: null,
      savings: 0,
      options: [{ name: 'Extra shot', price: 4000 }],
      note: 'tanpa es',
    },
  ],
  subtotal: 22000,
  discount: 0,
  taxBps: 0,
  tax: 0,
  total: 22000,
  rounding: 0,
  amountDue: 22000,
  paid: 50000,
  change: 28000,
  note: null,
  voucherDiscount: 0,
  memberName: null,
  receivableRest: null,
  status: 'completed',
  voidedAt: null,
  store: { name: 'Toko Sari Makmur', address: 'Jl. Melati 3', phone: '0812', receiptFooter: null },
} as unknown as SlipReceipt

const ticket: KitchenTicket = {
  stationId: 's1',
  stationName: 'Bar',
  receiptNumber: 4,
  queueLabel: 'A-014',
  orderLabel: 'Bungkus',
  ojolRef: null,
  tableLabel: null,
  cashier: 'Rina',
  createdAt: '2026-12-11T04:04:00Z',
  entries: [{ qty: 1, name: 'Es Kopi Susu', details: [], options: ['Extra shot'], note: 'tanpa es' }],
  printedAt: null,
  cancelled: false,
  voidPrintedAt: null,
  needsVoidTicket: false,
}

describe('thermal slips', () => {
  it('prints the receipt the struk page shows, every line inside 58 mm', () => {
    const lines = receiptSlip(receipt, 58)
    const all = lines.map((l) => l.t)
    expect(lines.every((l) => l.t.length <= (l.s === 2 ? 16 : 32))).toBe(true)
    expect(all[0]).toBe('TOKO SARI MAKMUR')
    expect(lines).toContainEqual({ t: 'A-014', a: 'c', b: true, s: 2 })
    expect(all).toContain('BUNGKUS')
    expect(all).toContain('1 PCS x Rp22.000        Rp22.000')
    expect(all).toContain('  + Extra shot           Rp4.000')
    expect(all).toContain('  Catatan: tanpa es')
    expect(all).toContain('Kembalian               Rp28.000')
    expect(all.at(-1)).toBe('Terima kasih, sampai jumpa lagi')
  })

  it('says a voided receipt is no longer valid', () => {
    const all = receiptSlip({ ...receipt, status: 'void', voidedAt: '2026-12-11T05:00:00Z' }, 80).map((l) => l.t)
    expect(all).toContain('DIBATALKAN')
    expect(all).toContain('Struk ini tidak berlaku')
  })

  it('prints a kitchen ticket without a price, and BATAL for a voided sale whose ticket went out', () => {
    const all = ticketSlip(ticket, 58).map((l) => l.t)
    expect(all.slice(0, 3)).toEqual(['BAR', 'A-014', 'BUNGKUS'])
    expect(all).toContain('1x Es Kopi Susu')
    expect(all).toContain('  Extra shot')
    expect(all.join('\n')).not.toMatch(/Rp/)
    const voided = ticketSlip({ ...ticket, cancelled: true, printedAt: '2026-12-11T04:05:00Z' }, 58).map((l) => l.t)
    expect(voided[1]).toBe('BATAL')
  })

  it('prints a test slip with a ruler as wide as the paper', () => {
    const lines = testSlip('Toko Sari', 'Printer Kasir', 80)
    expect(lines.find((l) => /^1234/.test(l.t))!.t).toHaveLength(48)
  })
})
