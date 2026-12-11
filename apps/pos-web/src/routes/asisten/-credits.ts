// Buying assistant credits (design 73 v5, plan 2026-12-11-006): the screen's pure logic, kept apart from React so it
// is tested on its own. pos-api owns every status and every amount; nothing here computes money.

export type CreditPackage = { code: string; price: number; credits: number; dpp: number; ppn: number }
export type Packages = { enabled: boolean; taxPerCent: number; validMonths: number; packages: CreditPackage[] }

export type PurchaseStatus = 'awaiting_payment' | 'paid' | 'expired' | 'failed' | 'cancelled'
const STATUSES: readonly PurchaseStatus[] = ['awaiting_payment', 'paid', 'expired', 'failed', 'cancelled']

export type Purchase = {
  id: string
  package: string
  amount: number
  credits: number
  status: PurchaseStatus
  createdAt: string
  paidAt: string | null
  creditsExpireAt: string | null
  receiptNumber: string | null
  /** The bill of a purchase that still waits; null when it does not wait or the bill is not made yet. */
  payment: { qrString: string | null; expiresAt: string | null; expired: boolean } | null
}

export type Receipt = {
  id: string
  number: string
  paidAt: string
  seller: string
  buyer: string | null
  credits: number
  creditsExpireAt: string | null
  total: number
  dpp: number
  ppn: number
  taxPerCent: number
}

export type PurchasePage = { items: Purchase[]; page: number; perPage: number; total: number }

/** The screen polls this often while a purchase waits, as the till does for a sale. */
export const POLL_MS = 3000

const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const whole = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null)

export function parsePackages(raw: unknown): Packages | null {
  const r = raw as Record<string, unknown> | null
  if (!r || !Array.isArray(r.packages)) return null
  const packages = (r.packages as Record<string, unknown>[])
    .map((p) => ({ code: text(p?.code), price: whole(p?.price), credits: whole(p?.credits), dpp: whole(p?.dpp), ppn: whole(p?.ppn) }))
    .filter((p): p is CreditPackage => p.code !== null && p.price !== null && p.credits !== null && p.dpp !== null && p.ppn !== null)
  return {
    enabled: r.enabled === true,
    taxPerCent: whole(r.taxPerCent) ?? 0,
    validMonths: whole(r.validMonths) ?? 0,
    packages,
  }
}

/** A purchase as pos-api answers it; null when the answer is not one (the screen then says it cannot be read). */
export function parsePurchase(raw: unknown): Purchase | null {
  const r = raw as Record<string, unknown> | null
  const id = text(r?.id)
  const amount = whole(r?.amount)
  const credits = whole(r?.credits)
  const status = STATUSES.find((s) => s === r?.status)
  if (!r || !id || amount === null || credits === null || !status) return null
  const pay = r.payment as Record<string, unknown> | null | undefined
  return {
    id,
    package: text(r.package) ?? '',
    amount,
    credits,
    status,
    createdAt: text(r.createdAt) ?? '',
    paidAt: text(r.paidAt),
    creditsExpireAt: text(r.creditsExpireAt),
    receiptNumber: text(r.receiptNumber),
    payment:
      status === 'awaiting_payment' && pay && typeof pay === 'object'
        ? { qrString: text(pay.qrString), expiresAt: text(pay.expiresAt), expired: pay.expired === true }
        : null,
  }
}

export function parsePurchasePage(raw: unknown): PurchasePage {
  const r = raw as Record<string, unknown> | null
  const items = Array.isArray(r?.items) ? (r.items as unknown[]).map(parsePurchase).filter((p): p is Purchase => p !== null) : []
  return { items, page: whole(r?.page) ?? 1, perPage: whole(r?.perPage) ?? items.length, total: whole(r?.total) ?? items.length }
}

export function parseReceipt(raw: unknown): Receipt | null {
  const r = raw as Record<string, unknown> | null
  const id = text(r?.id)
  const number = text(r?.number)
  const paidAt = text(r?.paidAt)
  const total = whole(r?.total)
  const dpp = whole(r?.dpp)
  const ppn = whole(r?.ppn)
  const credits = whole(r?.credits)
  if (!r || !id || !number || !paidAt || total === null || dpp === null || ppn === null || credits === null) return null
  // A receipt whose lines do not add up is not shown as one.
  if (dpp + ppn !== total) return null
  return {
    id,
    number,
    paidAt,
    seller: text(r.seller) ?? 'UMKMall',
    buyer: text(r.buyer),
    credits,
    creditsExpireAt: text(r.creditsExpireAt),
    total,
    dpp,
    ppn,
    taxPerCent: whole(r.taxPerCent) ?? 0,
  }
}

/**
 * What the pay step shows for a purchase:
 * - `waiting`: the QR and its time left;
 * - `qr_over`: the QR's time is over while pos-api still waits for money on its way (it never ends a purchase by a clock);
 * - `preparing`: the purchase is written and its bill is not made yet (the payment service gave no answer);
 * - the rest are pos-api's own final statuses.
 */
export type Stage = 'waiting' | 'qr_over' | 'preparing' | 'paid' | 'expired' | 'failed' | 'cancelled'

export function stageOf(p: Purchase, now: number): Stage {
  if (p.status !== 'awaiting_payment') return p.status
  if (!p.payment || !p.payment.qrString) return 'preparing'
  const end = p.payment.expiresAt ? new Date(p.payment.expiresAt).getTime() : Number.NaN
  if (p.payment.expired || (!Number.isNaN(end) && end <= now)) return 'qr_over'
  return 'waiting'
}

/** Only a purchase that still waits can change by itself. */
export const keepPolling = (p: Purchase) => p.status === 'awaiting_payment'

export function creditsLabel(n: number): string {
  return `${n.toLocaleString('id-ID')} kredit`
}

/** "11 Desember 2027", in the store's time. */
export function dateText(iso: string | null): string {
  if (!iso) return ''
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return ''
  return t.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' })
}

/** "11 Des 2026, 14.05", for the history and the receipt. */
export function dateTimeText(iso: string | null): string {
  if (!iso) return ''
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return ''
  const day = t.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' })
  const time = t.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
  return `${day}, ${time}`
}

export const STATUS_LABELS: Record<PurchaseStatus, string> = {
  awaiting_payment: 'Menunggu pembayaran',
  paid: 'Lunas',
  expired: 'Kedaluwarsa',
  failed: 'Gagal',
  cancelled: 'Dibatalkan',
}

export const STATUS_COLORS: Record<PurchaseStatus, 'warning' | 'success' | 'light' | 'danger'> = {
  awaiting_payment: 'warning',
  paid: 'success',
  expired: 'light',
  failed: 'danger',
  cancelled: 'light',
}

/** The words of a pay step that shows no QR. `rupiah` formats the amount. */
export function stageText(p: Purchase, stage: Exclude<Stage, 'waiting'>, rupiah: (n: number) => string): { title: string; body: string } {
  switch (stage) {
    case 'paid': {
      const until = dateText(p.creditsExpireAt)
      return {
        title: 'Pembayaran diterima',
        body: `Kuota bertambah ${creditsLabel(p.credits)}.${until ? ` Berlaku sampai ${until}.` : ''}`,
      }
    }
    case 'qr_over':
      return {
        title: 'Waktu kode QR ini habis',
        body: `Kalau Anda sudah membayar ${rupiah(p.amount)} sebelum waktunya habis, tekan Cek pembayaran. Kalau belum, buat kode baru.`,
      }
    case 'preparing':
      return {
        title: 'Kode QR belum siap',
        body: 'Layanan pembayaran belum menjawab. Belum ada uang yang ditarik. Buat kode baru untuk mencoba lagi.',
      }
    case 'expired':
      return { title: 'Kode QR kedaluwarsa', body: 'Pembelian ini tidak dibayar, jadi kuota tidak bertambah.' }
    case 'failed':
      return {
        title: 'Kode QR tidak bisa dibuat',
        body: 'Layanan pembayaran menolak permintaan ini. Tidak ada uang yang ditarik.',
      }
    case 'cancelled':
      return { title: 'Pembelian dibatalkan', body: 'Kuota tidak bertambah dan kode QR-nya sudah ditutup.' }
  }
}

/** The receipt's rows, top to bottom. */
export function receiptLines(r: Receipt, rupiah: (n: number) => string): { label: string; value: string; strong?: boolean }[] {
  const until = dateText(r.creditsExpireAt)
  return [
    { label: 'Nomor', value: r.number },
    { label: 'Tanggal', value: dateTimeText(r.paidAt) },
    { label: 'Penjual', value: r.seller },
    ...(r.buyer ? [{ label: 'Pembeli', value: r.buyer }] : []),
    { label: 'Barang', value: `Kuota Asisten POS ${creditsLabel(r.credits)}` },
    ...(until ? [{ label: 'Berlaku sampai', value: until }] : []),
    { label: 'Dasar pengenaan pajak (DPP)', value: rupiah(r.dpp) },
    { label: `PPN ${r.taxPerCent}%`, value: rupiah(r.ppn) },
    { label: 'Total dibayar', value: rupiah(r.total), strong: true },
    { label: 'Cara bayar', value: 'QRIS' },
  ]
}
