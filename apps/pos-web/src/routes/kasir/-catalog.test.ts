import { describe, expect, it } from 'vitest'
import type { Product } from './-api'
import {
  ALL_CATEGORIES,
  deviceCategories,
  failureKind,
  findDeviceBarcode,
  hasMorePages,
  isBrowsingFirstPage,
  mergeKnown,
  missingIds,
  searchDevice,
  shownLabel,
  tillProductsPath,
} from './-catalog'
import { addUnloaded, droppedCount, droppedNotice, linesToKeep, mergeRestored, NO_UNLOADED, unloadedPart, unloadedText } from './-cart'

const p = (id: string, extra: Partial<Product> = {}): Product => ({
  id,
  name: id,
  sku: id.toUpperCase(),
  unit: 'PCS',
  sellingPrice: 10_000,
  units: [],
  type: 'product',
  isActive: true,
  stock: 5,
  lowStockThreshold: 2,
  category: { id: 'minum', name: 'Minuman' },
  ...extra,
})

describe('till catalog paths (plan 2026-12-04-001)', () => {
  it('asks for active sellable products, 100 a page, with only what was given', () => {
    expect(tillProductsPath()).toBe('/catalog/products?use=sale&active=true&perPage=100')
    expect(tillProductsPath({ facets: true })).toBe('/catalog/products?use=sale&active=true&perPage=100&facets=categories')
    const path = new URL(tillProductsPath({ q: '  kopi susu ', categoryId: 'c1', page: 3 }), 'http://x')
    expect(path.searchParams.get('q')).toBe('kopi susu')
    expect(path.searchParams.get('categoryId')).toBe('c1')
    expect(path.searchParams.get('page')).toBe('3')
  })

  it('leaves out "Semua", page 1, a blank search and repeated ids; cuts the search at 100 and ids at 100', () => {
    const path = new URL(tillProductsPath({ q: '   ', categoryId: ALL_CATEGORIES, page: 1, ids: ['a', 'b', 'a'] }), 'http://x')
    expect(path.searchParams.has('q')).toBe(false)
    expect(path.searchParams.has('categoryId')).toBe(false)
    expect(path.searchParams.has('page')).toBe(false)
    expect(path.searchParams.get('ids')).toBe('a,b')
    const long = new URL(tillProductsPath({ q: 'x'.repeat(150), ids: Array.from({ length: 150 }, (_, i) => `id${i}`) }), 'http://x')
    expect(long.searchParams.get('q')).toHaveLength(100)
    expect(long.searchParams.get('ids')!.split(',')).toHaveLength(100)
    expect(new URL(tillProductsPath({ variantGroupId: 'g1' }), 'http://x').searchParams.get('variantGroupId')).toBe('g1')
  })

  it('browses the first page only with no search and every category', () => {
    expect(isBrowsingFirstPage('', ALL_CATEGORIES)).toBe(true)
    expect(isBrowsingFirstPage('  ', ALL_CATEGORIES)).toBe(true)
    expect(isBrowsingFirstPage('teh', ALL_CATEGORIES)).toBe(false)
    expect(isBrowsingFirstPage('', 'c1')).toBe(false)
  })

  it('says how many are shown of how many, and whether a next page exists', () => {
    expect(shownLabel(100, 100)).toBeNull()
    expect(shownLabel(100, null)).toBeNull()
    expect(shownLabel(100, 1342)).toBe('Menampilkan 100 dari 1.342 produk')
    expect(hasMorePages(1, 100)).toBe(false)
    expect(hasMorePages(1, 101)).toBe(true)
    expect(hasMorePages(2, 201)).toBe(true)
    expect(hasMorePages(3, 201)).toBe(false)
  })
})

describe('the device catalog without signal', () => {
  const rows = [
    p('teh', { name: 'Teh Manis', barcodes: ['8991001'] }),
    p('kopi', { name: 'Kopi Susu', sku: 'KS-1' }),
    p('roti', { name: 'Roti Bakar', category: { id: 'makan', name: 'Makanan' }, barcodes: ['8992002'] }),
  ]

  it('finds every word in the name, SKU or a barcode, in the chosen category', () => {
    expect(searchDevice(rows, '', ALL_CATEGORIES).map((x) => x.id)).toEqual(['teh', 'kopi', 'roti'])
    expect(searchDevice(rows, 'susu kopi', ALL_CATEGORIES).map((x) => x.id)).toEqual(['kopi'])
    expect(searchDevice(rows, 'ks-1', ALL_CATEGORIES).map((x) => x.id)).toEqual(['kopi'])
    expect(searchDevice(rows, '8992', ALL_CATEGORIES).map((x) => x.id)).toEqual(['roti'])
    expect(searchDevice(rows, '', 'makan').map((x) => x.id)).toEqual(['roti'])
    expect(searchDevice(rows, 'teh', 'makan')).toEqual([])
  })

  it('matches a scanned code exactly, never part of a longer one', () => {
    expect(findDeviceBarcode(rows, ' 8991001 ')?.id).toBe('teh')
    expect(findDeviceBarcode(rows, '8991')).toBeNull()
    expect(findDeviceBarcode(rows, '')).toBeNull()
    expect(findDeviceBarcode([p('x')], '123')).toBeNull()
  })

  it('counts its categories by name', () => {
    expect(deviceCategories(rows)).toEqual([
      { id: 'makan', name: 'Makanan', count: 1 },
      { id: 'minum', name: 'Minuman', count: 2 },
    ])
  })
})

describe('products the till knows', () => {
  it('keeps the newest copy of a product and leaves the old map alone', () => {
    const old = mergeKnown(new Map(), [p('teh', { stock: 5 })])
    const next = mergeKnown(old, [p('teh', { stock: 1 }), p('kopi')])
    expect(old.get('teh')?.stock).toBe(5)
    expect(next.get('teh')?.stock).toBe(1)
    expect([...next.keys()]).toEqual(['teh', 'kopi'])
  })

  it('names the ids of saved lines it does not know, once each, ignoring junk', () => {
    const known = mergeKnown(new Map(), [p('teh')])
    expect(missingIds([{ productId: 'teh' }, { productId: 'kopi' }, { productId: 'kopi' }, null, { productId: 3 }], known)).toEqual(['kopi'])
    expect(missingIds('nope', known)).toEqual([])
  })

  it('brings saved lines back around lines tapped meanwhile, the tapped line winning', () => {
    const line = (id: string, qty: number) => ({ product: p(id), unit: null, qty })
    expect(mergeRestored([line('teh', 2), line('kopi', 1)], [line('kopi', 5)])).toEqual([line('teh', 2), line('kopi', 5)])
    expect(mergeRestored([line('teh', 2)], [])).toEqual([line('teh', 2)])
  })
})

describe('why a till read failed (pr252-01)', () => {
  it('never takes a server error for a lost signal', () => {
    expect(failureKind({ ok: false, status: 500, error: 'x' }, false)).toBe('refused')
    // pos-api out of reach from pos-web: pos-web answered, so it is a server error too
    expect(failureKind({ ok: false, status: 0, error: 'x' }, false)).toBe('refused')
    expect(failureKind({ ok: false, status: 500, error: 'x' }, true)).toBe('refused')
    expect(failureKind(new TypeError('Failed to fetch'), false)).toBe('no_answer')
    expect(failureKind(new Error('boom'), true)).toBe('no_answer')
    expect(failureKind(new Error('boom'), false)).toBe('error')
    expect(failureKind(null, false)).toBe('error')
  })
})

describe('lines whose products could not be loaded (PR 255 review)', () => {
  const saved = {
    lines: [
      { productId: 'teh', qty: 2 },
      { productId: 'beras', qty: 1, unit: 'Karung' },
      { productId: 'beras', qty: 0 },
      null,
    ],
    note: '',
    discounts: { 'beras:karung': { kind: 'amount', value: 500 }, 'teh:': { kind: 'percent', value: 10 } },
  }

  it('keeps the waiting lines with their discounts, never the loaded ones or bad lines', () => {
    expect(unloadedPart(saved, ['beras'])).toEqual({
      lines: [{ productId: 'beras', qty: 1, unit: 'Karung' }],
      discounts: { 'beras:karung': { kind: 'amount', value: 500 } },
    })
    expect(unloadedPart(saved, [])).toEqual(NO_UNLOADED)
    expect(unloadedPart('junk', ['beras'])).toEqual(NO_UNLOADED)
  })

  it('stores them after the cart, adds new ones once, and still has them after a failed reload', () => {
    const waiting = unloadedPart(saved, ['beras'])
    expect(linesToKeep([{ productId: 'teh', qty: 2 }], waiting)).toEqual([
      { productId: 'teh', qty: 2 },
      { productId: 'beras', qty: 1, unit: 'Karung' },
    ])
    const again = addUnloaded(waiting, unloadedPart(saved, ['beras', 'teh']))
    expect(again.lines.map((l) => l.productId)).toEqual(['beras', 'teh'])
    // a reload that got no answer keeps every waiting line
    expect(unloadedPart(again, ['beras', 'teh'])).toEqual(again)
    expect(unloadedText(2)).toContain('2 barang')
  })
})

describe('saved lines of products no longer sold (persona retest)', () => {
  it('counts the valid saved lines that came back neither into the cart nor waiting', () => {
    const saved = { lines: [{ productId: 'a', qty: 1 }, { productId: 'b', qty: 2 }, { productId: 'c', qty: 1 }, { productId: 'x', qty: 0 }], note: '' }
    expect(droppedCount(saved, 1, 1)).toBe(1)
    expect(droppedCount(saved, 3, 0)).toBe(0)
    expect(droppedCount(null, 0, 0)).toBe(0)
    expect(droppedNotice(1)).toBe('1 barang di keranjang tersimpan tidak dijual lagi dan dikeluarkan dari pesanan.')
  })
})
