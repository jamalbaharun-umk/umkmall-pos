import { describe, expect, it } from 'vitest'
import { writeOffErrors } from './-write-off'

describe('write-off form (a6-07)', () => {
  it('needs a whole number up to the stock and a reason', () => {
    expect(writeOffErrors({ qty: '', reason: '' }, 5)).toEqual({ qty: 'Isi jumlah yang dikurangi', reason: 'Pilih alasannya' })
    expect(writeOffErrors({ qty: '1,5', reason: 'lost' }, 5).qty).toBe('Jumlah harus bilangan bulat lebih dari 0')
    expect(writeOffErrors({ qty: '0', reason: 'lost' }, 5).qty).toBe('Jumlah harus bilangan bulat lebih dari 0')
    expect(writeOffErrors({ qty: '6', reason: 'lost' }, 5).qty).toBe('Stok hanya 5')
    expect(writeOffErrors({ qty: '5', reason: 'expired' }, 5)).toEqual({})
  })
})
