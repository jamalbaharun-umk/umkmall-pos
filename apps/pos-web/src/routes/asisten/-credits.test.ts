import { describe, expect, it } from 'vitest'
import { rupiah } from '../../lib/rupiah'
import {
  creditsLabel,
  dateText,
  dateTimeText,
  keepPolling,
  parsePackages,
  parsePurchase,
  parsePurchasePage,
  parseReceipt,
  receiptLines,
  stageOf,
  stageText,
  type Purchase,
} from './-credits'

const NOW = Date.parse('2026-12-11T05:00:00Z')
const waiting = (over: Partial<Purchase> = {}): Purchase => ({
  id: 'p1',
  package: 'k300',
  amount: 25_000,
  credits: 300,
  status: 'awaiting_payment',
  createdAt: '2026-12-11T04:59:00Z',
  paidAt: null,
  creditsExpireAt: null,
  receiptNumber: null,
  payment: { qrString: 'QR', expiresAt: '2026-12-11T05:14:00Z', expired: false },
  ...over,
})

describe('buying credits: what pos-api answers', () => {
  it('reads the packages and drops one that is not whole numbers', () => {
    const p = parsePackages({
      enabled: true,
      taxPerCent: 11,
      validMonths: 12,
      packages: [
        { code: 'k100', price: 10_000, credits: 100, dpp: 9_009, ppn: 991 },
        { code: 'bad', price: 10.5, credits: 100, dpp: 9, ppn: 1 },
      ],
    })
    expect(p).toEqual({
      enabled: true,
      taxPerCent: 11,
      validMonths: 12,
      packages: [{ code: 'k100', price: 10_000, credits: 100, dpp: 9_009, ppn: 991 }],
    })
    expect(parsePackages(null)).toBeNull()
    expect(parsePackages({ enabled: 'yes', packages: [] })?.enabled).toBe(false)
  })

  it('reads a purchase, keeps a bill only while it waits, and refuses a status it does not know', () => {
    const raw = { ...waiting(), payment: { qrString: 'QR', expiresAt: '2026-12-11T05:14:00Z', expired: false, id: 'secret' } }
    expect(parsePurchase(raw)).toEqual(waiting())
    expect(parsePurchase({ ...raw, status: 'paid', paidAt: '2026-12-11T05:01:00Z' })?.payment).toBeNull()
    expect(parsePurchase({ ...raw, status: 'refunded' })).toBeNull()
    expect(parsePurchase({ ...raw, amount: '25000' })).toBeNull()
    expect(parsePurchase(null)).toBeNull()
  })

  it('reads a page of purchases and leaves out rows it cannot read', () => {
    expect(parsePurchasePage({ items: [waiting(), { id: 1 }], page: 2, perPage: 10, total: 12 })).toEqual({
      items: [waiting()],
      page: 2,
      perPage: 10,
      total: 12,
    })
    expect(parsePurchasePage(null)).toEqual({ items: [], page: 1, perPage: 0, total: 0 })
  })
})

describe('buying credits: the pay step', () => {
  it('shows the QR while it is valid and says so when its time is over', () => {
    expect(stageOf(waiting(), NOW)).toBe('waiting')
    // The screen's own clock passes the QR's time before pos-api says anything.
    expect(stageOf(waiting(), Date.parse('2026-12-11T05:14:00Z'))).toBe('qr_over')
    expect(stageOf(waiting({ payment: { qrString: 'QR', expiresAt: '2026-12-11T05:14:00Z', expired: true } }), NOW)).toBe('qr_over')
  })

  it('says the QR is not ready when the purchase has no bill yet', () => {
    expect(stageOf(waiting({ payment: null }), NOW)).toBe('preparing')
    expect(stageOf(waiting({ payment: { qrString: null, expiresAt: null, expired: false } }), NOW)).toBe('preparing')
  })

  it('follows pos-api for every final status and polls only while the purchase waits', () => {
    for (const status of ['paid', 'expired', 'failed', 'cancelled'] as const) {
      const p = waiting({ status, payment: null })
      expect(stageOf(p, NOW)).toBe(status)
      expect(keepPolling(p)).toBe(false)
    }
    expect(keepPolling(waiting())).toBe(true)
    expect(keepPolling(waiting({ payment: null }))).toBe(true)
  })

  it('tells what happened in each state, with the credits and the date they last until', () => {
    const paid = waiting({ status: 'paid', payment: null, creditsExpireAt: '2027-12-11T05:01:00Z' })
    expect(stageText(paid, 'paid', rupiah)).toEqual({
      title: 'Pembayaran diterima',
      body: 'Kuota bertambah 300 kredit. Berlaku sampai 11 Desember 2027.',
    })
    expect(stageText(waiting(), 'qr_over', rupiah).body).toContain('Rp25.000')
    for (const stage of ['preparing', 'expired', 'failed', 'cancelled', 'qr_over', 'paid'] as const) {
      const t = stageText(waiting(), stage, rupiah)
      expect(t.title.length).toBeGreaterThan(5)
      expect(`${t.title}${t.body}`).not.toMatch(/—|undefined|null/)
    }
  })
})

describe('buying credits: the receipt', () => {
  const raw = {
    id: 'p1',
    number: 'KA-20261211-0B0F6A52',
    paidAt: '2026-12-11T07:05:00Z',
    seller: 'UMKMall',
    buyer: 'Toko Berkah',
    credits: 300,
    creditsExpireAt: '2027-12-11T07:05:00Z',
    total: 25_000,
    dpp: 22_523,
    ppn: 2_477,
    taxPerCent: 11,
  }

  it('lists seller, buyer, DPP, PPN and the total', () => {
    const r = parseReceipt(raw)!
    expect(receiptLines(r, rupiah)).toEqual([
      { label: 'Nomor', value: 'KA-20261211-0B0F6A52' },
      { label: 'Tanggal', value: dateTimeText(raw.paidAt) },
      { label: 'Penjual', value: 'UMKMall' },
      { label: 'Pembeli', value: 'Toko Berkah' },
      { label: 'Barang', value: 'Kuota Asisten POS 300 kredit' },
      { label: 'Berlaku sampai', value: '11 Desember 2027' },
      { label: 'Dasar pengenaan pajak (DPP)', value: 'Rp22.523' },
      { label: 'PPN 11%', value: 'Rp2.477' },
      { label: 'Total dibayar', value: 'Rp25.000', strong: true },
      { label: 'Cara bayar', value: 'QRIS' },
    ])
    // A store without a profile has no buyer line.
    expect(receiptLines(parseReceipt({ ...raw, buyer: null })!, rupiah).map((l) => l.label)).not.toContain('Pembeli')
  })

  it('is not a receipt when its tax lines do not add up to the total', () => {
    expect(parseReceipt({ ...raw, ppn: 2_478 })).toBeNull()
    expect(parseReceipt({ ...raw, number: '' })).toBeNull()
    expect(parseReceipt(null)).toBeNull()
  })
})

describe('buying credits: words', () => {
  it('writes credits and dates the Indonesian way, in the store’s time', () => {
    expect(creditsLabel(1700)).toBe('1.700 kredit')
    // 18:30 UTC is the next day in Jakarta.
    expect(dateText('2026-12-11T18:30:00Z')).toBe('12 Desember 2026')
    expect(dateTimeText('2026-12-11T07:05:00Z')).toBe('11 Des 2026, 14.05')
    expect(dateText(null)).toBe('')
    expect(dateText('nonsense')).toBe('')
  })
})
