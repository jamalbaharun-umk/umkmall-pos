import { describe, expect, it } from 'vitest'
import { answerLost, batchToast, hidePreview, lostAnswerText, overBatchText, showPreview, storefrontLabel, storefrontRefusal } from './-storefront'

const p = (o: Partial<{ isActive: boolean; type: string; sellingPrice: number; storefront: boolean }> = {}) => ({
  isActive: true,
  type: 'product',
  sellingPrice: 12_000,
  storefront: false,
  ...o,
})

describe('Tampilkan di Etalase (design 70)', () => {
  it('locks inactive products, ingredients and Rp0 prices, as pos-api does', () => {
    expect(storefrontRefusal(p())).toBeNull()
    expect(storefrontRefusal(p({ isActive: false }))).toBe('inactive')
    expect(storefrontRefusal(p({ type: 'ingredient' }))).toBe('ingredient')
    expect(storefrontRefusal(p({ sellingPrice: 0 }))).toBe('no_price')
    expect(storefrontRefusal(p({ type: 'service' }))).toBeNull()
  })

  it('says "Siap tampil" only while chosen and eligible, else "Tidak tampil"', () => {
    expect(storefrontLabel(p({ storefront: true }))).toBe('Siap tampil')
    expect(storefrontLabel(p({ storefront: true, isActive: false }))).toBe('Tidak tampil')
    expect(storefrontLabel(p())).toBe('Tidak tampil')
  })

  it('previews the count before showing, with the reasons for the rest', () => {
    expect(showPreview([p(), p(), p({ isActive: false })])).toEqual({
      ok: 2,
      title: 'Tampilkan 2 produk?',
      detail: 'Dari 3 produk: 2 bisa, 1 tidak aktif.',
    })
    expect(showPreview([p({ type: 'ingredient' })])).toMatchObject({ ok: 0, title: 'Tidak ada produk yang bisa tampil' })
    // g70-12: a product already ready is not counted again.
    expect(showPreview([p({ storefront: true }), p()])).toMatchObject({ ok: 1, detail: 'Dari 2 produk: 1 bisa, 1 sudah siap tampil.' })
    expect(showPreview([p({ storefront: true })])).toMatchObject({ ok: 0, title: 'Semua sudah siap tampil' })
    expect(hidePreview([p({ storefront: true }), p()])).toEqual({
      ok: 1,
      title: 'Sembunyikan 1 produk?',
      detail: 'Dari 2 produk: 1 disembunyikan, 1 sudah tidak tampil.',
    })
    expect(hidePreview([p()])).toMatchObject({ ok: 0, title: 'Produk ini sudah tidak tampil' })
  })

  it('tells what changed and what was left out', () => {
    const none = { inactive: 0, ingredient: 0, no_price: 0 }
    expect(batchToast({ show: true, changed: 3, already: 0, refused: { ...none, inactive: 1 }, missing: 0 })).toEqual({
      text: 'Disimpan. 3 produk siap tampil saat Etalase UMKMall aktif. Tidak berubah: 1 tidak aktif',
      changed: true,
    })
    expect(batchToast({ show: false, changed: 2, already: 0, refused: none, missing: 1 }).text).toBe(
      '2 produk disembunyikan dari Etalase. Tidak berubah: 1 sudah dihapus',
    )
    expect(batchToast({ show: true, changed: 1, already: 1, refused: none, missing: 0 }).text).toBe(
      'Disimpan. 1 produk siap tampil saat Etalase UMKMall aktif. Tidak berubah: 1 sudah siap tampil',
    )
    // V3f-03: a retry after a lost answer finds the products already as asked: a success, not a problem.
    expect(batchToast({ show: true, changed: 0, already: 1, refused: none, missing: 0 })).toEqual({
      text: 'Sudah tersimpan. 1 produk siap tampil saat Etalase UMKMall aktif',
      changed: true,
    })
    expect(batchToast({ show: false, changed: 0, already: 2, refused: none, missing: 1 }).text).toBe(
      'Sudah tersimpan. 2 produk tidak tampil di Etalase. Tidak berubah: 1 sudah dihapus',
    )
    // g70-06: nothing changed is never a green "Disimpan".
    expect(batchToast({ show: true, changed: 0, already: 0, refused: { ...none, inactive: 1 }, missing: 0 })).toEqual({
      text: 'Tidak ada produk yang berubah: 1 tidak aktif.',
      changed: false,
    })
  })

  it('says the 100-product limit on the bar, before any confirm (g70b-02)', () => {
    expect(overBatchText(100)).toBeNull()
    expect(overBatchText(101)).toBe('Paling banyak 100 produk sekali ubah. Hapus centang 1 produk dulu.')
  })
})

describe('a lost answer (V3f-03)', () => {
  it('is no signal, a timeout or a server error, never a refusal', () => {
    expect(answerLost({ ok: false, status: 0 })).toBe(true)
    expect(answerLost({ ok: false })).toBe(true)
    expect(answerLost({ ok: false, status: 502 })).toBe(true)
    expect(answerLost({ ok: false, status: 422 })).toBe(false)
    expect(answerLost({ ok: true })).toBe(false)
  })
  it('never says the batch was not saved', () => {
    const t = lostAnswerText(true)
    expect(t.what).toBe('Jawaban dari server tidak sampai, jadi belum pasti produk sudah tampil di Etalase.')
    expect(t.what).not.toMatch(/belum tersimpan/)
    expect(t.primary).toBe('retry')
  })
})
