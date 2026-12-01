import { describe, expect, it } from 'vitest'
import { offlineSaveText } from './offline-save-note'

describe('offline save note (R9 a6-04)', () => {
  it('says plainly that the form is not kept on the device and what to do', () => {
    const t = offlineSaveText('Pembelian')
    expect(t).toMatch(/^Tidak ada sinyal\. Pembelian belum bisa disimpan/)
    expect(t).toContain('tidak disimpan di HP')
    expect(t).toContain('setelah sinyal kembali')
    expect(t).not.toMatch(/—/)
  })
})
