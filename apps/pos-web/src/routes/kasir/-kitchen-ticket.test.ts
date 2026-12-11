import { describe, expect, it } from 'vitest'
import { entryLines, printedState, printKind, toMark, type KitchenTicket } from './-kitchen-ticket'

const ticket = (p: Partial<KitchenTicket>): KitchenTicket => ({
  stationId: 's1',
  stationName: 'Dapur',
  receiptNumber: 4,
  queueLabel: 'A-014',
  orderLabel: 'Bungkus',
  ojolRef: null,
  tableLabel: null,
  cashier: 'Rina',
  createdAt: '2026-12-11T04:04:00Z',
  entries: [],
  printedAt: null,
  cancelled: false,
  voidPrintedAt: null,
  needsVoidTicket: false,
  ...p,
})

describe('kitchen ticket lines', () => {
  it('prints the quantity and name, the paket items, the options and the note, never a price', () => {
    expect(entryLines({ qty: 1, name: 'Paket Hemat A', details: ['Nasi putih', 'Ayam goreng'], options: [], note: null })).toEqual([
      '1x Paket Hemat A',
      '  Nasi putih, Ayam goreng',
    ])
    expect(entryLines({ qty: 1, name: 'Es Kopi Susu', details: [], options: ['Normal', 'Extra shot'], note: ' tanpa es ' })).toEqual([
      '1x Es Kopi Susu',
      '  Normal, Extra shot',
      '  Catatan: tanpa es',
    ])
  })
})

describe('what the device prints and reports', () => {
  it('prints the order ticket, and BATAL only where the order ticket went out', () => {
    expect(printKind(ticket({}))).toBe('order')
    expect(printKind(ticket({ cancelled: true, printedAt: '2026-12-11T04:05:00Z' }))).toBe('void')
    expect(printKind(ticket({ cancelled: true }))).toBeNull()
    expect(toMark([ticket({}), ticket({ stationId: 's2', cancelled: true })])).toEqual([{ stationId: 's1', kind: 'order' }])
  })
  it('says printed once the ticket of its kind went out', () => {
    expect(printedState(ticket({}))).toBe(false)
    expect(printedState(ticket({ printedAt: 'x' }))).toBe(true)
    expect(printedState(ticket({ cancelled: true, printedAt: 'x' }))).toBe(false)
    expect(printedState(ticket({ cancelled: true, printedAt: 'x', voidPrintedAt: 'y' }))).toBe(true)
  })
})
