import { describe, expect, it } from 'vitest'
import {
  asPromoSearch,
  chosenWindow,
  customerNote,
  duringText,
  filterPromos,
  headline,
  pairWidths,
  pctText,
  rangeError,
  shortRange,
  voucherUseText,
  type Promo,
  type PromoResult,
} from './-hasil-promosi'

const ID = '0b6f1c2e-1111-4a5b-8c9d-123456789abc'
const promos: Promo[] = [
  { id: ID, code: 'ONGKIR', name: 'Gratis Ongkir', startDate: '2026-12-01', expired: '2026-12-31', status: 'running' },
  { id: 'x', code: 'GAJIAN10', name: 'Diskon Gajian', startDate: '2026-11-25', expired: '2026-11-28', status: 'ended' },
]
const win = (o: Partial<PromoResult['before']> = {}) => ({
  from: '2026-11-21',
  to: '2026-11-24',
  revenue: 3_200_000,
  orders: 64,
  averageOrder: 50_000,
  newCustomers: 12,
  returningCustomers: 41,
  ordersWithoutCustomer: 11,
  ...o,
})
const result = (o: Partial<PromoResult> = {}): PromoResult => ({
  today: '2026-12-03',
  shift: 'previous',
  days: 4,
  requestedTo: '2026-11-28',
  running: false,
  comparable: true,
  before: win(),
  during: win({ from: '2026-11-25', to: '2026-11-28', revenue: 4_480_000, orders: 82, newCustomers: 21, returningCustomers: 49, ordersWithoutCustomer: 12 }),
  change: { revenue: 1_280_000, revenuePct: 40, ordersPct: 28.1, averageOrderPct: 9.3 },
  discountGiven: 458_000,
  vouchers: [],
  ...o,
})

describe('Hasil promosi (design 69)', () => {
  it('keeps only a valid search', () => {
    expect(asPromoSearch({ promo: ID, from: '2026-11-25', to: '2026-11-28', shift: 'week', x: 1 })).toEqual({
      promo: ID,
      from: '2026-11-25',
      to: '2026-11-28',
      shift: 'week',
    })
    expect(asPromoSearch({ promo: 'abc', from: '2026-11-28', to: '2026-11-25', shift: 'month' })).toEqual({})
  })

  it('opens the running promotion, the chosen one, or own dates', () => {
    expect(chosenWindow(promos, {})).toMatchObject({ promo: { code: 'ONGKIR' }, from: '2026-12-01', to: '2026-12-31' })
    expect(chosenWindow(promos, { promo: 'x' })).toMatchObject({ promo: { code: 'GAJIAN10' }, to: '2026-11-28' })
    expect(chosenWindow(promos, { from: '2026-11-01', to: '2026-11-03' })).toEqual({ promo: undefined, from: '2026-11-01', to: '2026-11-03' })
    expect(chosenWindow([], {})).toBeNull()
    expect(chosenWindow([{ ...promos[0], status: 'upcoming' }], {})).toBeNull()
  })

  it('names the periods "Sebelum promo" and "Selama promo", and a running one up to today', () => {
    expect(shortRange('2026-11-25', '2026-11-28')).toBe('25 sampai 28 Nov')
    expect(shortRange('2026-11-28', '2026-12-03')).toBe('28 Nov sampai 3 Des')
    expect(duringText(result())).toBe('Selama promo 25 sampai 28 Nov')
    expect(duringText(result({ running: true }))).toBe('Berjalan, sampai hari ini (3 Des)')
  })

  it('says revenue and the voucher discount, never profit', () => {
    expect(headline(result())).toBe('Omzet naik Rp1.280.000, diskon voucher diberikan Rp458.000.')
    const down = headline(result({ change: { revenue: -400_000, revenuePct: -12.5, ordersPct: -12.5, averageOrderPct: 0 }, discountGiven: 60_000 }))
    expect(down).toBe('Omzet turun Rp400.000, diskon voucher diberikan Rp60.000.')
    expect(headline(result())).not.toMatch(/untung/i)
  })

  it('writes percents the Indonesian way, none without a comparison', () => {
    expect(pctText(40)).toBe('+40%')
    expect(pctText(-12.5)).toBe('-12,5%')
    expect(pctText(0)).toBe('0%')
    expect(pctText(null)).toBeNull()
  })

  it('draws two bars from zero', () => {
    expect(pairWidths(3_200_000, 4_480_000)).toEqual([71, 100])
    expect(pairWidths(0, 10)).toEqual([0, 100])
    expect(pairWidths(1, 1000)).toEqual([2, 100])
    expect(pairWidths(0, 0)).toEqual([0, 0])
  })

  it('counts people apart from orders without a name', () => {
    expect(customerNote(result())).toBe(
      '12 pesanan tanpa nama pelanggan tidak dihitung. Sebelum promo: 12 baru, 41 kembali, 11 tanpa nama.',
    )
    expect(voucherUseText({ uses: 37, kuotaLeft: 63 })).toBe('37 dipakai, sisa kuota 63')
  })

  it('searches by name or code, and checks own dates', () => {
    expect(filterPromos(promos, 'gaj').map((p) => p.code)).toEqual(['GAJIAN10'])
    expect(filterPromos(promos, 'ongkir').map((p) => p.code)).toEqual(['ONGKIR'])
    expect(filterPromos(promos, ' ')).toHaveLength(2)
    expect(rangeError('', '2026-12-01', '2026-12-03')).toBe('Isi kedua tanggal')
    expect(rangeError('2026-12-02', '2026-12-01', '2026-12-03')).toMatch(/sebelum tanggal mulai/)
    expect(rangeError('2026-12-05', '2026-12-06', '2026-12-03')).toMatch(/belum mulai/)
    expect(rangeError('2026-12-01', '2026-12-06', '2026-12-03')).toBeUndefined()
  })
})
