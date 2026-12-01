import { describe, expect, it } from 'vitest'
import { columnLines, doneText, extrasText, importFileError, importToast, previewSummary, rowName, SAMPLE_CSV, saveLabel } from './-import'

describe('product import screen (UMK-2129)', () => {
  it('reads only a CSV that is neither empty nor too large, and says how to save an Excel sheet', () => {
    expect(importFileError({ name: 'produk.csv', size: 10, type: '' })).toBeUndefined()
    expect(importFileError({ name: 'x', size: 10, type: 'text/csv' })).toBeUndefined()
    expect(importFileError({ name: 'produk.xlsx', size: 10, type: '' })).toContain('Simpan sebagai')
    expect(importFileError({ name: 'foto.png', size: 10, type: 'image/png' })).toBe('Pilih berkas CSV (.csv).')
    expect(importFileError({ name: 'a.csv', size: 0, type: '' })).toBe('Berkas ini kosong.')
    expect(importFileError({ name: 'a.csv', size: 1_600_001, type: '' })).toContain('Maksimal 2.000')
  })

  it('words the buttons, the summary and the toast', () => {
    expect(saveLabel(2)).toBe('Simpan 2 baris yang benar')
    expect(saveLabel(0)).toBe('Tidak ada baris yang benar')
    expect(previewSummary({ total: 3, okCount: 3, errorCount: 0 })).toBe('3 baris siap disimpan.')
    expect(previewSummary({ total: 4, okCount: 2, errorCount: 2 })).toMatch(/^2 dari 4 baris siap disimpan\. 2 baris ditandai/)
    expect(importToast({ created: 24, failed: [] })).toBe('24 produk ditambahkan')
    expect(importToast({ created: 2, failed: [{}] })).toBe('2 produk ditambahkan, 1 baris tidak disimpan')
    // A product saved without its opening stock is not a row "tidak disimpan".
    expect(importToast({ created: 2, failed: [{ saved: true }] })).toBe('2 produk ditambahkan')
    expect(doneText({ created: 3, failed: [{}, { saved: true }] })).toBe(
      '3 produk ditambahkan. 1 baris tidak disimpan. 1 produk tersimpan tanpa stok awal.',
    )
    expect(doneText({ created: 1, failed: [{}] })).toBe('1 produk ditambahkan. 1 baris tidak disimpan.')
  })

  it('offers a sample whose header names the columns pos-api reads', () => {
    expect(SAMPLE_CSV.split('\r\n')[0]).toBe(
      'Nama;Harga jual;Harga modal;SKU;Kategori;Satuan;Barcode;Stok;Ukuran;Warna;Satuan lain;Isi;Harga satuan lain;Min grosir;Harga grosir;Kedaluwarsa',
    )
  })
})
describe('columnLines (UMK-2177)', () => {
  it('names the read columns and the ignored ones', () => {
    const l = columnLines({
      read: [
        { header: 'Nama', field: 'name' },
        { header: 'Quantity', field: 'stock' },
      ],
      ignored: ['Warna'],
    })
    expect(l.read).toBe('Kolom yang dibaca: Nama, Quantity → Stok awal.')
    expect(l.ignored).toBe('Kolom yang diabaikan: Warna.')
    expect(columnLines({ read: [], ignored: [] }).ignored).toBeUndefined()
  })
})

describe('rowName (UMK-2163)', () => {
  it('names a variant row by its colour and size', () => {
    expect(rowName({ name: 'Kaos Polos', size: 'S', color: 'Hitam' })).toBe('Kaos Polos · Hitam S')
    expect(rowName({ name: 'Kaos Polos', size: 'M', color: null })).toBe('Kaos Polos · M')
    expect(rowName({ name: 'Beras', size: null, color: null })).toBe('Beras')
  })
})

describe('a6-16: the extras of a preview row', () => {
  const rp = (n: number) => `Rp${n.toLocaleString('id-ID')}`
  it('says the bigger unit, the wholesale tier and the expiry in one line', () => {
    expect(
      extrasText({ pack: { name: 'Dus', unitQty: 24, price: 78000 }, tier: { minQty: 12, price: 3200 }, expiresAt: '2027-12-31' }, rp),
    ).toBe('Dus isi 24 Rp78.000 · Grosir mulai 12: Rp3.200 · Kedaluwarsa 31/12/2027')
  })
  it('shows a dash when the row has none', () => {
    expect(extrasText({}, rp)).toBe('Tidak ada')
  })
})
