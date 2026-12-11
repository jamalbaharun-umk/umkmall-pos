import { describe, expect, it } from 'vitest'
import { API_DOWN, UMKMALL_DOWN } from './api.server'
import { isServerDown } from './server-down'

describe('isServerDown', () => {
  it('reads the two "no answer from the server" messages', () => {
    expect(isServerDown(new Error(API_DOWN))).toBe(true)
    expect(isServerDown(new Error(UMKMALL_DOWN))).toBe(true)
  })
  it('leaves every other failure to the plain error screen', () => {
    expect(isServerDown(new Error('Produk tidak ditemukan.'))).toBe(false)
    expect(isServerDown('Tidak bisa terhubung ke server kasir')).toBe(false)
    expect(isServerDown(undefined)).toBe(false)
  })
})
