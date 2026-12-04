import { describe, expect, it } from 'vitest'
import type { Product } from './-api'
import { DEVICE_CATALOG_FRESH_MS, DEVICE_CATALOG_MAX, TILL_PAGE_SIZE } from './-catalog'
import { catalogIsFresh, memoryCatalogStore, warmDeviceCatalog, type CatalogPage } from './-catalog-cache'

const p = (id: string): Product => ({
  id,
  name: id,
  sku: id,
  unit: 'PCS',
  sellingPrice: 1_000,
  units: [],
  type: 'product',
  isActive: true,
  stock: 1,
  lowStockThreshold: 0,
  category: { id: 'c', name: 'C' },
})
const catalogOf = (n: number) => Array.from({ length: n }, (_, i) => p(`p${i}`))
const pager = (all: Product[], calls: number[] = []) => async (page: number): Promise<CatalogPage> => {
  calls.push(page)
  return { data: all.slice((page - 1) * TILL_PAGE_SIZE, page * TILL_PAGE_SIZE), total: all.length }
}

describe('the device catalog copy (plan 2026-12-04-001 D4)', () => {
  it('pages the whole catalog into the actor record, then stays fresh for 30 minutes', async () => {
    const store = memoryCatalogStore()
    const calls: number[] = []
    let now = 1_000_000
    expect(await warmDeviceCatalog(store, 'a1', pager(catalogOf(250), calls), { now: () => now })).toBe('filled')
    expect(calls).toEqual([1, 2, 3])
    const kept = await store.get('a1')
    expect(kept?.products).toHaveLength(250)
    expect(kept?.complete).toBe(true)
    now += DEVICE_CATALOG_FRESH_MS - 1
    expect(await warmDeviceCatalog(store, 'a1', pager(catalogOf(250), calls), { now: () => now })).toBe('fresh')
    expect(calls).toEqual([1, 2, 3])
    now += 1
    expect(catalogIsFresh(kept, now)).toBe(false)
    expect(await warmDeviceCatalog(store, 'a1', pager(catalogOf(10), calls), { now: () => now })).toBe('filled')
    expect((await store.get('a1'))?.products).toHaveLength(10)
  })

  it('keeps one copy per actor: another login never reads it', async () => {
    const store = memoryCatalogStore()
    await warmDeviceCatalog(store, 'a1', pager(catalogOf(3)))
    expect(await store.get('a2')).toBeNull()
    expect(await warmDeviceCatalog(store, '', pager(catalogOf(3)))).toBe('stopped')
    expect(await warmDeviceCatalog(null, 'a1', pager(catalogOf(3)))).toBe('stopped')
  })

  it('keeps the old copy when a page gets no answer or the till closes midway', async () => {
    const store = memoryCatalogStore()
    await warmDeviceCatalog(store, 'a1', pager(catalogOf(5)), { now: () => 0 })
    const failing = async (page: number): Promise<CatalogPage> => {
      if (page === 2) throw new Error('offline')
      return { data: catalogOf(TILL_PAGE_SIZE), total: 300 }
    }
    expect(await warmDeviceCatalog(store, 'a1', failing, { now: () => DEVICE_CATALOG_FRESH_MS * 2 })).toBe('stopped')
    expect((await store.get('a1'))?.products).toHaveLength(5)
    let open = true
    const closing = async (page: number): Promise<CatalogPage> => {
      open = false
      return { data: catalogOf(TILL_PAGE_SIZE).map((x) => ({ ...x, id: `${x.id}-${page}` })), total: 300 }
    }
    expect(await warmDeviceCatalog(store, 'a1', closing, { now: () => DEVICE_CATALOG_FRESH_MS * 2, live: () => open })).toBe('stopped')
    expect((await store.get('a1'))?.products).toHaveLength(5)
  })

  it('stops at 5,000 products and drops a product seen twice while paging', async () => {
    const store = memoryCatalogStore()
    const calls: number[] = []
    expect(await warmDeviceCatalog(store, 'a1', pager(catalogOf(DEVICE_CATALOG_MAX + 700), calls))).toBe('filled')
    expect(calls).toHaveLength(DEVICE_CATALOG_MAX / TILL_PAGE_SIZE)
    expect((await store.get('a1'))?.products).toHaveLength(DEVICE_CATALOG_MAX)
    const shifted = async (page: number): Promise<CatalogPage> => ({
      // a new product pushed the list down by one between pages: the first page's last row comes again
      data: page === 1 ? catalogOf(TILL_PAGE_SIZE) : [p(`p${TILL_PAGE_SIZE - 1}`), p('last')],
      total: TILL_PAGE_SIZE + 2,
    })
    await warmDeviceCatalog(store, 'a2', shifted)
    expect((await store.get('a2'))?.products).toHaveLength(TILL_PAGE_SIZE + 1)
  })
})
