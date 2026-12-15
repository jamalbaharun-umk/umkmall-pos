import { describe, expect, it } from 'vitest'
import { MAX_LINES, itemsOf, orderMessage, phoneText, step, totalOf, waLink, type Cart } from './-wa'

const gula = { productId: 'g', name: 'Gula 1 kg', price: 12_000 }

describe('katalog cart (G2b)', () => {
  it('adds, removes and drops a line at zero', () => {
    let c: Cart = {}
    c = step(c, gula, 1)
    c = step(c, gula, 1)
    expect(itemsOf(c)).toBe(2)
    expect(totalOf(c)).toBe(24_000)
    c = step(c, gula, -1)
    c = step(c, gula, -1)
    expect(c).toEqual({})
    expect(step(c, gula, -1)).toEqual({})
  })

  it('refuses a new line past the limit but still changes an existing one', () => {
    let c: Cart = {}
    for (let i = 0; i < MAX_LINES; i += 1) c = step(c, { productId: `p${i}`, name: `B${i}`, price: 1 }, 1)
    expect(step(c, { productId: 'new', name: 'Baru', price: 1 }, 1)).toBe(c)
    expect(itemsOf(step(c, { productId: 'p0', name: 'B0', price: 1 }, 1))).toBe(MAX_LINES + 1)
  })
})

describe('WhatsApp message (G2b)', () => {
  const sent = {
    code: 'K7Q2',
    storeName: 'Toko Sari',
    waPhone: '6281234567890',
    lines: [{ name: 'Gula 1 kg', qty: 2, price: 12_000, total: 24_000 }],
    total: 24_000,
  }

  it('puts the code first and the address only for delivery', () => {
    const m = orderMessage(sent, { name: 'Bu Ani', delivery: true, address: 'Jl. Mawar 3', note: '' })
    expect(m.split('\n').slice(0, 3)).toEqual([
      'Halo Toko Sari, saya pesan lewat katalog Tokolio.',
      'Kode pesanan: K7Q2',
      'Nama: Bu Ani',
    ])
    expect(m).toContain('2 x Gula 1 kg Rp24.000')
    expect(m).toContain('Cara terima: Diantar')
    expect(m).toContain('Alamat: Jl. Mawar 3')
    expect(m).not.toContain('Catatan')
    const pickup = orderMessage(sent, { name: 'Bu Ani', delivery: false, address: 'Jl. Mawar 3', note: 'jam 5' })
    expect(pickup).not.toContain('Alamat')
    expect(pickup).toContain('Catatan: jam 5')
  })

  it('links to the store chat with the message encoded', () => {
    expect(waLink('6281234567890', 'a b&c')).toBe('https://wa.me/6281234567890?text=a%20b%26c')
    expect(phoneText('6281234567890')).toBe('0812-3456-7890')
  })
})
