import { describe, expect, it } from 'vitest'
import { firstFieldMessage } from './field-focus'

const labels = { name: 'Nama produk', costPrice: 'Harga modal', barcodes: 'Barcode' }

describe('firstFieldMessage (F6-05)', () => {
  it('names the first marked field in form order', () => {
    expect(
      firstFieldMessage({ sellingPrice: undefined, costPrice: 'Tidak boleh di atas harga jual', name: 'Wajib diisi' }, ['name', 'costPrice'], labels),
    ).toBe('Nama produk: Wajib diisi')
  })
  it('does not repeat a label the message already starts with', () => {
    expect(firstFieldMessage({ costPrice: 'Harga modal tidak boleh di atas harga jual' }, ['costPrice'], labels)).toBe(
      'Harga modal tidak boleh di atas harga jual',
    )
  })
  it('uses the root of a nested key and answers null without errors', () => {
    expect(firstFieldMessage({ 'barcodes.1': 'Sudah dipakai' }, [], labels)).toBe('Barcode: Sudah dipakai')
    expect(firstFieldMessage({}, ['name'], labels)).toBeNull()
  })
})
