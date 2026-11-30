import { afterEach, describe, expect, it, vi } from 'vitest'
import { OFFLINE_TEXT, SERVER_UNREACHABLE_TEXT, describeError, isSafeText } from './describe-error'

const FALLBACK = 'Pengeluaran belum tersimpan.'

afterEach(() => vi.unstubAllGlobals())

describe('describeError', () => {
  it('422 shows pos-api text and the fix; 400 too', () => {
    const d = describeError({ status: 422, error: 'Jumlah harus lebih dari Rp0.' }, FALLBACK)
    expect(d.what).toBe('Jumlah harus lebih dari Rp0.')
    expect(d.todo).toMatch(/ditandai merah/)
    expect(d.code).toBe('422')
    expect(describeError({ status: 422 }, FALLBACK).what).toBe('Isian belum benar.')
    expect(describeError({ status: 400 }, FALLBACK).code).toBe('400')
  })

  it('403 never echoes the server text', () => {
    const d = describeError({ status: 403, error: 'Forbidden resource sales.void' }, FALLBACK)
    expect(d.what).toBe('Akun Anda tidak boleh melakukan ini.')
    expect(d.primary).toBe('none')
  })

  it('404 offers a reload', () => {
    const d = describeError({ status: 404, error: 'x' }, FALLBACK)
    expect(d.what).toMatch(/tidak ditemukan/)
    expect(d.primary).toBe('reload')
  })

  it('a6-11: a 409 that says what to change does not send the person to reload the page', () => {
    const cat = describeError(
      { status: 409, code: 'category_in_use', error: 'Kategori ini masih dipakai 3 produk. Pindahkan produknya ke kategori lain dulu.' },
      FALLBACK,
    )
    expect(cat).toMatchObject({ code: 'CATEGORY_IN_USE', primary: 'none' })
    expect(cat.what).toMatch(/3 produk/)
    expect(cat.todo).not.toMatch(/muat ulang/i)
    const sku = describeError({ status: 409, error: 'SKU sudah dipakai Teh Botol', errors: { sku: 'SKU sudah dipakai Teh Botol' } }, FALLBACK)
    expect(sku).toMatchObject({ what: 'SKU sudah dipakai Teh Botol', primary: 'none' })
    expect(sku.todo).not.toMatch(/muat ulang/i)
  })

  it('409 uses the refusal text when safe, a generic one otherwise', () => {
    expect(describeError({ status: 409, error: 'Stok Minyak tinggal 3 pcs.' }, FALLBACK).what).toBe(
      'Stok Minyak tinggal 3 pcs.',
    )
    expect(describeError({ status: 409, error: 'duplicate key value violates unique constraint (sql)' }, FALLBACK).what).toMatch(
      /bentrok/,
    )
  })

  it('429 and 423 say it is locked and how long', () => {
    const d = describeError({ status: 429, retryAfter: 45 }, FALLBACK)
    expect(d.what).toMatch(/Terlalu banyak percobaan/)
    expect(d.todo).toMatch(/45 detik/)
    expect(describeError({ status: 423, retryAfter: 300 }, FALLBACK).todo).toMatch(/5 menit/)
  })

  it('5xx and 503 are a system problem with a retry, never the server text', () => {
    for (const status of [500, 502, 503]) {
      const d = describeError({ status, error: 'TypeError: cannot read properties of undefined' }, FALLBACK)
      expect(d.what).toMatch(/gangguan di sistem kami/)
      expect(d.primary).toBe('retry')
      expect(d.code).toBe(String(status))
    }
  })

  it('no answer (status 0, offline flag, fetch failure) is OFFLINE', () => {
    expect(describeError({ status: 0, error: 'x' }, FALLBACK).code).toBe('OFFLINE')
    expect(describeError({ status: 0 }, FALLBACK).what).toBe(SERVER_UNREACHABLE_TEXT)
    expect(describeError({ offline: true }, FALLBACK).what).toBe(OFFLINE_TEXT)
    expect(describeError(new TypeError('Failed to fetch'), FALLBACK).code).toBe('OFFLINE')
    expect(describeError(new Error('Tidak bisa terhubung ke server kasir.'), FALLBACK).code).toBe('OFFLINE')
  })

  it('a browser that reports offline wins over a missing status', () => {
    vi.stubGlobal('navigator', { onLine: false })
    expect(describeError({ error: 'Gagal' }, FALLBACK).what).toBe(OFFLINE_TEXT)
  })

  it('a wrong PIN has its own text and never shows the PIN', () => {
    const d = describeError({ code: 'PIN_INVALID', error: 'PIN 123456 salah' }, FALLBACK)
    expect(d.what).toBe('PIN yang dimasukkan tidak cocok.')
    expect(d.code).toBe('PIN_INVALID')
  })

  it('a WhatsApp sign-in the POS has no account for says so, never "sesi berakhir" (UMK-2084)', () => {
    const d = describeError({ status: 409, code: 'umkmall_account_missing', error: 'x' }, FALLBACK)
    expect(d).toMatchObject({ what: 'Akun UMKMall ini belum terhubung ke POS.', code: 'UMKMALL_ACCOUNT_MISSING', primary: 'none' })
  })

  it('401 asks to sign in again', () => {
    expect(describeError({ status: 401 }, FALLBACK).primary).toBe('signin')
  })

  it('with no status it trusts safe text only, else the caller fallback', () => {
    expect(describeError({ error: 'Kategori masih dipakai produk.' }, FALLBACK).what).toBe('Kategori masih dipakai produk.')
    expect(describeError(new Error('Bearer abc.def.ghi'), FALLBACK).what).toBe(FALLBACK)
    expect(describeError(undefined, FALLBACK)).toMatchObject({ what: FALLBACK, code: 'UNKNOWN' })
  })

  it('a stable code is shown, a free-text code is not', () => {
    expect(describeError({ status: 409, code: 'DRAWER_INSUFFICIENT', error: 'Uang laci kurang.' }, FALLBACK).code).toBe(
      'DRAWER_INSUFFICIENT',
    )
    expect(describeError({ status: 409, code: 'oops <script>' }, FALLBACK).code).toBe('409')
  })
})

describe('isSafeText', () => {
  it('blocks tokens, internals, long digit runs (PIN or phone) and long text', () => {
    for (const bad of [
      'Bearer eyJhbGciOi',
      'select * from pos.sales',
      'PIN 123456 salah',
      'Hubungi 081234567890',
      'Hubungi 0812-3456-7890',
      'ECONNREFUSED 127.0.0.1',
      '<html>Bad gateway</html>',
      'x'.repeat(300),
      '',
      undefined,
    ])
      expect(isSafeText(bad)).toBe(false)
  })
  it('allows ordinary Indonesian sentences with rupiah', () => {
    expect(isSafeText('Uang di laci Rp1.390.000, tetapi Anda mengambil Rp2.000.000.')).toBe(true)
  })
})

describe('payment gateway codes (UMK-1991)', () => {
  it('a known lower-case code gets its sentence and an upper-case help code', () => {
    const d = describeError({ status: 409, code: 'already_paid', error: 'server text' }, FALLBACK)
    expect(d.what).toMatch(/sudah membayar/)
    expect(d.code).toBe('ALREADY_PAID')
  })
  it('works on a 503 too, which otherwise is a generic outage text', () => {
    expect(describeError({ status: 503, code: 'payment_unavailable' }, FALLBACK).what).toMatch(/tidak ada yang berubah/)
    expect(describeError({ status: 503 }, FALLBACK).what).toMatch(/gangguan/)
  })
  it('never overrides the strict wording of 401, 403, 404, 422 and 429', () => {
    for (const status of [401, 403, 404, 429]) {
      expect(describeError({ status, code: 'payment_refused' }, FALLBACK).what).not.toMatch(/menolak permintaan/)
    }
    expect(describeError({ status: 422, code: 'payment_refused', error: 'Isi catatan.' }, FALLBACK).what).toBe('Isi catatan.')
  })
  it('an unknown code is ignored', () => {
    expect(describeError({ status: 409, code: 'whatever' }, FALLBACK).what).toMatch(/bentrok/)
  })

  it('a shift close refused for waiting sales names them "Menunggu Mn" and says what to do (UMK-2058)', () => {
    const d = describeError(
      { status: 409, code: 'sales_awaiting_payment', error: 'Masih ada penjualan yang menunggu pembayaran: #3, #1 (25/11)' },
      FALLBACK,
    )
    expect(d.what).toBe('Masih ada penjualan yang menunggu pembayaran: Menunggu M3, Menunggu M1 (25/11)')
    expect(d.todo).toMatch(/batalkan/)
    expect(d.todo).toMatch(/Tutup shift/)
    expect(d.primary).toBe('none')
  })

  it('a cash sale saved but not recorded (503 with a sale id) never says nothing was saved, and agrees with the banner', () => {
    const d = describeError({ status: 503, code: 'sale_saved_unpaid' }, FALLBACK)
    expect(d.what).toMatch(/sudah tersimpan/)
    expect(d.what).not.toMatch(/tidak tersimpan/)
    expect(d.todo).toMatch(/Menunggu/)
    expect(d.primary).toBe('retry')
    expect(d.code).toBe('PAYMENT_UNAVAILABLE')
  })
  it('a customer who still owes: the server names them, the dialog says what to do first (design 60)', () => {
    const d = describeError({ status: 409, code: 'member_has_debt', error: 'Pak Joko masih berutang Rp75.000.' }, FALLBACK)
    expect(d).toMatchObject({ what: 'Pak Joko masih berutang Rp75.000.', code: 'MEMBER_HAS_DEBT', primary: 'retry' })
    expect(d.todo).toContain('Lunasi')
  })
  it('a phone number another customer has: advice to use that customer or another number, never "muat ulang" (a5L-04)', () => {
    const d = describeError(
      { status: 409, code: 'PHONE_DUPLICATE', error: 'Nomor HP sudah dipakai pelanggan lain: Bu Siti.' },
      FALLBACK,
    )
    expect(d).toMatchObject({ what: 'Nomor HP sudah dipakai pelanggan lain: Bu Siti.', code: 'PHONE_DUPLICATE', primary: 'none' })
    expect(d.todo).not.toContain('Muat ulang')
  })
})
