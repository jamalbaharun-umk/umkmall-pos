import { describe, expect, it } from 'vitest'
import type { RestaurantSettings } from '../pengaturan/-restaurant'
import {
  currentOrder,
  isOjol,
  needsApp,
  NO_ORDER,
  offeredTypes,
  orderFields,
  orderText,
  priceSignature,
  showsSegment,
  startOrder,
} from './-order-type'

const ON: RestaurantSettings = {
  enabled: true,
  menuOptions: true,
  lineNotes: true,
  orderTypes: true,
  bundles: true,
  kitchenTickets: true,
  queueNumbers: true,
  dineIn: true,
  takeaway: true,
  ojol: true,
  defaultOrderType: 'takeaway',
}

describe('order type at the till (design 76)', () => {
  it('offers the types that are on, none with the mode or the feature off', () => {
    expect(offeredTypes(ON)).toEqual(['dine_in', 'takeaway', 'ojol'])
    expect(offeredTypes({ ...ON, ojol: false })).toEqual(['dine_in', 'takeaway'])
    expect(offeredTypes({ ...ON, enabled: false })).toEqual([])
    expect(offeredTypes({ ...ON, orderTypes: false })).toEqual([])
    expect(showsSegment(ON)).toBe(true)
    expect(showsSegment({ ...ON, dineIn: false, ojol: false })).toBe(false)
  })

  it('starts at the owner starting type, else the first one on; a type switched off falls back', () => {
    expect(startOrder(ON).type).toBe('takeaway')
    expect(startOrder({ ...ON, takeaway: false }).type).toBe('dine_in')
    expect(startOrder({ ...ON, enabled: false })).toEqual(NO_ORDER)
    const ojol = { ...NO_ORDER, type: 'ojol' as const, app: 'gofood' as const }
    expect(currentOrder(ojol, ON)).toBe(ojol)
    expect(currentOrder(ojol, { ...ON, ojol: false }).type).toBe('takeaway')
    expect(currentOrder(ojol, { ...ON, enabled: false })).toEqual(NO_ORDER)
  })

  it('ojol waits for its app, then reads "Ojol, GoFood"', () => {
    const o = { ...NO_ORDER, type: 'ojol' as const }
    expect(needsApp(o)).toBe(true)
    expect(isOjol(o)).toBe(false)
    const go = { ...o, app: 'gofood' as const }
    expect(needsApp(go)).toBe(false)
    expect(isOjol(go)).toBe(true)
    expect(orderText(go)).toBe('Ojol, GoFood')
    expect(orderText({ ...NO_ORDER, type: 'takeaway' })).toBe('Bungkus')
    expect(orderText(NO_ORDER)).toBe('')
  })

  it('sends only what pos-api takes, trimmed and cut to its limits', () => {
    expect(orderFields(NO_ORDER)).toEqual({})
    expect(orderFields({ ...NO_ORDER, type: 'dine_in', tableLabel: '  Meja 5 ', ojolRef: 'ignored' })).toEqual({
      orderType: 'dine_in',
      tableLabel: 'Meja 5',
    })
    expect(orderFields({ type: 'ojol', app: 'grabfood', tableLabel: '', ojolRef: ` ${'x'.repeat(50)}` })).toEqual({
      orderType: 'ojol',
      ojolApp: 'grabfood',
      ojolRef: 'x'.repeat(40),
    })
    expect(orderFields({ ...NO_ORDER, type: 'takeaway', tableLabel: 'y'.repeat(30) }).tableLabel).toHaveLength(20)
  })

  it('asks pos-api for a new price only when ojol is chosen or left', () => {
    expect(priceSignature({ ...NO_ORDER, type: 'dine_in', tableLabel: '5' })).toBe(priceSignature({ ...NO_ORDER, type: 'takeaway' }))
    expect(priceSignature({ ...NO_ORDER, type: 'ojol', app: 'gofood' })).not.toBe(priceSignature({ ...NO_ORDER, type: 'takeaway' }))
    // Ojol without its app yet prices as normal; picking the app asks for the ojol quote.
    expect(priceSignature({ ...NO_ORDER, type: 'ojol' })).toBe(priceSignature({ ...NO_ORDER, type: 'takeaway' }))
  })
})
