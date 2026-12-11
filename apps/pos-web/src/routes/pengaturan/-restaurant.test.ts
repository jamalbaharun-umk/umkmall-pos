import { describe, expect, it } from 'vitest'
import {
  BUSINESS_KINDS,
  FOOD_KINDS,
  firstOpenStep,
  lastOrderTypeOff,
  startWords,
  stepsLeftText,
  switchToast,
  type RestaurantSettings,
  type RestaurantSetup,
} from './-restaurant'

const base: RestaurantSettings = {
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
  defaultOrderType: 'dine_in',
}

describe('Mode restoran rules (design 74)', () => {
  it('words a switch toast', () => {
    expect(switchToast('Mode restoran', true)).toBe('Mode restoran menyala')
    expect(switchToast('Paket', false)).toBe('Paket mati')
  })

  it('knows when a switch would turn off the last order type', () => {
    expect(lastOrderTypeOff(base, 'ojol')).toBe(false)
    expect(lastOrderTypeOff({ ...base, dineIn: false, takeaway: false }, 'ojol')).toBe(true)
  })

  it('offers six business kinds and marks four of them as food', () => {
    expect(BUSINESS_KINDS).toHaveLength(6)
    expect(BUSINESS_KINDS.filter((k) => FOOD_KINDS.includes(k.value)).map((k) => k.value)).toEqual([
      'restaurant',
      'cafe',
      'bakery',
      'catering',
    ])
  })

  it('counts the open steps and points at the first one', () => {
    const s: RestaurantSetup = {
      visible: true,
      complete: false,
      doneCount: 2,
      steps: [
        { key: 'menu_options', label: 'Isi pilihan menu pertama', done: false, to: '/catalog/products' },
        { key: 'order_types', label: 'Pilih jenis pesanan', done: true, to: '/pengaturan/mode-restoran' },
        { key: 'printer', label: 'Hubungkan printer', done: false, to: '/pengaturan/printer' },
        { key: 'kitchen_tickets', label: 'Atur tiket dapur', done: false, to: '/pengaturan/tiket-dapur' },
        { key: 'bundle', label: 'Buat satu paket', done: true, to: '/catalog/products' },
      ],
    }
    expect(stepsLeftText(s)).toBe('3 dari 5 langkah belum selesai')
    const first = firstOpenStep(s)!
    expect(first.key).toBe('menu_options')
    expect(startWords(first)).toBe('Mulai dari pilihan menu')
    expect(firstOpenStep({ ...s, steps: s.steps.map((x) => ({ ...x, done: true })) })).toBeNull()
  })
})
