import { describe, expect, it } from 'vitest'
import { batchToast, showPreview, storefrontLabel, storefrontRefusal, toggleId } from './-storefront'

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
  })

  it('tells what changed and what was left out', () => {
    const none = { inactive: 0, ingredient: 0, no_price: 0 }
    expect(batchToast({ show: true, changed: 3, refused: { ...none, inactive: 1 }, missing: 0 })).toBe(
      'Disimpan. 3 produk siap tampil saat Etalase UMKMall aktif. Tidak berubah: 1 tidak aktif',
    )
    expect(batchToast({ show: false, changed: 2, refused: none, missing: 1 })).toBe(
      '2 produk disembunyikan dari Etalase. Tidak berubah: 1 sudah dihapus',
    )
    expect(batchToast({ show: true, changed: 1, refused: none, missing: 0 })).toBe('Disimpan. 1 produk siap tampil saat Etalase UMKMall aktif')
  })

  it('toggles one id in the selection', () => {
    expect(toggleId(['a'], 'b')).toEqual(['a', 'b'])
    expect(toggleId(['a', 'b'], 'a')).toEqual(['b'])
  })
})
