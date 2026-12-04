import { describe, expect, it } from 'vitest'
import {
  asPromoSearch,
  beforeText,
  chosenWindow,
  clampWindow,
  customerNote,
  duringText,
  filterPromos,
  futureStartError,
  headline,
  noBeforeText,
  SHIFTS,
  pairWidths,
  pctText,
  promoDates,
  rangeError,
  rangeProblem,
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
    const today = '2026-12-03'
    expect(chosenWindow(promos, {}, today)).toMatchObject({ promo: { code: 'ONGKIR' }, from: '2026-12-01', to: today, clipped: false })
    expect(chosenWindow(promos, { promo: 'x' }, today)).toMatchObject({ promo: { code: 'GAJIAN10' }, to: '2026-11-28' })
    expect(chosenWindow(promos, { from: '2026-11-01', to: '2026-11-03' }, today)).toEqual({
      promo: undefined,
      from: '2026-11-01',
      to: '2026-11-03',
      clipped: false,
    })
    expect(chosenWindow([], {}, today)).toBeNull()
    expect(chosenWindow([{ ...promos[0], status: 'upcoming' }], {}, today)).toBeNull()
  })

  it('keeps a long voucher inside what pos-api reads: cut at today, then the last 366 days', () => {
    // README thread: a voucher valid for two years made the page fail (pos-api caps a range at 366 days).
    const year2: Promo = { id: ID, code: 'SETIA', name: 'Member setia', startDate: '2025-01-01', expired: '2027-12-31', status: 'running' }
    expect(chosenWindow([year2], {}, '2026-12-03')).toMatchObject({ from: '2025-12-03', to: '2026-12-03', clipped: true })
    expect(clampWindow('2026-01-01', '2026-12-31', '2026-12-03')).toEqual({ from: '2026-01-01', to: '2026-12-03', clipped: false })
    expect(clampWindow('2024-02-01', '2025-01-31', '2026-12-03')).toEqual({ from: '2024-02-01', to: '2025-01-31', clipped: false })
    expect(clampWindow('2024-01-01', '2025-01-31', '2026-12-03')).toMatchObject({ from: '2024-02-01', clipped: true })
    expect(rangeError('2025-01-01', '2026-12-01', '2026-12-03')).toMatch(/366 hari/)
  })

  it('names the periods "Sebelum promo" and "Selama promo", and a running one up to today', () => {
    expect(shortRange('2026-11-25', '2026-11-28')).toBe('25 sampai 28 Nov')
    expect(shortRange('2026-11-28', '2026-12-03')).toBe('28 Nov sampai 3 Des')
    // g69-17: a range across a year names both years.
    expect(shortRange('2025-12-28', '2026-01-03')).toBe('28 Des 2025 sampai 3 Jan 2026')
    // g69c-02: dates wholly in another year than today's name it; this year's stay short.
    expect(shortRange('2025-01-01', '2025-01-05', '2026-12-03')).toBe('1 sampai 5 Jan 2025')
    expect(shortRange('2025-03-01', '2025-04-02', '2026-12-03')).toBe('1 Mar sampai 2 Apr 2025')
    expect(shortRange('2025-01-01', '2025-01-01', '2026-12-03')).toBe('1 Jan 2025')
    expect(shortRange('2026-11-25', '2026-11-28', '2026-12-03')).toBe('25 sampai 28 Nov')
    const old: Promo = { id: 'y', code: 'LAMA', name: 'Lama', startDate: '2025-01-01', expired: '2027-12-31', status: 'running' }
    expect(promoDates(old, '2026-12-03')).toBe('1 Jan 2025 sampai sekarang')
    expect(promoDates(promos[0], '2026-12-03')).toBe('1 Des sampai sekarang')
    expect(promoDates({ ...old, expired: '2025-02-01', status: 'ended' }, '2026-12-03')).toBe('1 Jan sampai 1 Feb 2025')
    expect(duringText(result())).toBe('Selama promo 25 sampai 28 Nov')
    expect(duringText(result({ running: true }))).toBe('Berjalan, sampai hari ini (3 Des)')
    // Mid-sentence the word is lower case but the month keeps its capital (README thread QA).
    expect(beforeText(result(), true)).toBe('sebelum promo 21 sampai 24 Nov')
    expect(beforeText(result())).toBe('Sebelum promo 21 sampai 24 Nov')
  })

  it('says revenue and the voucher discount, never profit', () => {
    expect(headline(result())).toBe('Omzet naik Rp1.280.000, diskon voucher diberikan Rp458.000.')
    const down = headline(result({ change: { revenue: -400_000, revenuePct: -12.5, ordersPct: -12.5, averageOrderPct: 0 }, discountGiven: 60_000 }))
    expect(down).toBe('Omzet turun Rp400.000, diskon voucher diberikan Rp60.000.')
    expect(headline(result())).not.toMatch(/untung/i)
    // g69-06: nothing sold right before: no "naik", and the window is named by its dates.
    const none = result({ comparable: false, before: win({ revenue: 0, orders: 0 }), change: { revenue: 4_480_000, revenuePct: null, ordersPct: null, averageOrderPct: null } })
    expect(headline(none)).toBe('Omzet selama promo Rp4.480.000, diskon voucher diberikan Rp458.000.')
    expect(noBeforeText(none)).toBe('Tidak ada penjualan 21 sampai 24 Nov, jadi persen tidak dihitung.')
  })

  it('writes percents the Indonesian way, none without a comparison', () => {
    expect(pctText(40)).toBe('+40%')
    expect(pctText(-12.5)).toBe('-12,5%')
    expect(pctText(0)).toBe('0%')
    expect(pctText(null)).toBeNull()
  })

  it('keeps the comparison switch to short labels (g69-10)', () => {
    for (const s of SHIFTS) expect(s.label.length).toBeLessThanOrEqual(15)
  })

  it('draws two bars from zero', () => {
    expect(pairWidths(3_200_000, 4_480_000)).toEqual([71, 100])
    expect(pairWidths(0, 10)).toEqual([0, 100])
    expect(pairWidths(1, 1000)).toEqual([2, 100])
    expect(pairWidths(0, 0)).toEqual([0, 0])
  })

  it('counts people apart from orders without a name', () => {
    expect(customerNote(result())).toBe(
      '12 pesanan tanpa nama pelanggan, artinya kasir tidak memilih pelanggan saat bayar. Pesanan ini tidak masuk hitungan Baru atau Kembali. Sebelum promo: 12 baru, 41 kembali, 11 pesanan tanpa nama pelanggan.',
    )
    expect(voucherUseText({ uses: 37, kuotaLeft: 63 })).toBe('37 dipakai, sisa kuota 63')
    expect(voucherUseText({ uses: 4, kuotaLeft: 4, deleted: true })).toBe('4 dipakai, voucher sudah dihapus')
  })

  it('searches by name or code, and checks own dates', () => {
    expect(filterPromos(promos, 'gaj').map((p) => p.code)).toEqual(['GAJIAN10'])
    expect(filterPromos(promos, 'ongkir').map((p) => p.code)).toEqual(['ONGKIR'])
    expect(filterPromos(promos, ' ')).toHaveLength(2)
    expect(rangeProblem('', '2026-12-01', '2026-12-03')).toEqual({ on: 'from', message: 'Isi tanggal mulai' })
    expect(rangeProblem('2026-12-01', '', '2026-12-03')).toEqual({ on: 'to', message: 'Isi tanggal akhir' })
    expect(rangeProblem('2026-12-02', '2026-12-01', '2026-12-03')).toMatchObject({ on: 'to', message: expect.stringMatching(/sebelum tanggal mulai/) })
    // g69-19: a start after today is said on the start, in plain words, also when the end is before it.
    expect(rangeProblem('2026-12-05', '2026-12-06', '2026-12-03')).toEqual({ on: 'from', message: 'Tanggal mulai paling lambat hari ini, 3 Des.' })
    expect(rangeProblem('2026-12-05', '2026-12-04', '2026-12-03')?.on).toBe('from')
    expect(rangeError('2026-12-01', '2026-12-06', '2026-12-03')).toBeUndefined()
    // g69c-03: own dates in the URL that start after today get the start's message, not "akhir sebelum mulai".
    expect(futureStartError({ from: '2027-01-01', to: '2027-01-05' }, '2026-12-03')).toBe('Tanggal mulai paling lambat hari ini, 3 Des.')
    expect(futureStartError({ from: '2026-12-03', to: '2027-01-05' }, '2026-12-03')).toBeUndefined()
    expect(futureStartError({}, '2026-12-03')).toBeUndefined()
  })
})
