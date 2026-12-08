import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test, expect, type Store } from './support/fixtures'
import { loose } from './support/ui'

/** Three Kopi Susu (Rp12.000, cost Rp5.000) sold in cash today, and a Rp6.000 expense outside the drawer. */
async function dayOfSales(store: Store) {
  const p = await store.product({ name: 'Kopi Susu', sellingPrice: 12000, costPrice: 5000 })
  await store.openShift()
  await store.api('POST', '/sales', { lines: [{ productId: p.id, qty: 3 }], paid: 40000 })
  await store.api('POST', '/expenses', { amount: 6000, category: 'sewa', source: 'outside' }, { 'idempotency-key': randomUUID() })
}

test('dashboard shows today\'s sales, transactions and profit', async ({ ownerPage: page, store }) => {
  await dayOfSales(store)
  await page.goto('/')
  const summary = page.getByRole('region', { name: 'Ringkasan penjualan' })
  await expect(summary).toContainText(loose('Penjualan hari ini Rp36.000'))
  await expect(summary).toContainText(loose('Transaksi 1'))
  await expect(summary).toContainText(loose('Untung dari jualan Rp21.000'))
  await expect(page.getByRole('group', { name: /Penjualan 7 hari: .*Rp36.000/ })).toBeVisible()
})

test('sales report: rows, totals and the quick ranges', async ({ ownerPage: page, store }) => {
  await dayOfSales(store)
  await page.goto('/laporan/penjualan')
  await expect(page.getByRole('row', { name: /Kopi Susu 3 Rp12.000 Rp36.000 Rp15.000 Rp21.000/ })).toBeVisible()
  await expect(page.getByRole('main')).toContainText(loose('Uang masuk dari jualan Rp36.000'))
  await page.getByRole('button', { name: 'Kemarin' }).click()
  await expect(page.getByRole('row', { name: /Kopi Susu/ })).toHaveCount(0)
  await page.getByRole('button', { name: '7 hari' }).click()
  await expect(page.getByRole('row', { name: /Kopi Susu 3/ })).toBeVisible()
})

test('product, cashier and purchase reports open with today\'s figures', async ({ ownerPage: page, store }) => {
  await dayOfSales(store)
  await page.goto('/laporan/produk')
  await expect(page.getByRole('row', { name: /Kopi Susu/ }).first()).toContainText('Rp36.000')
  await page.goto('/laporan/shift')
  await expect(page.getByRole('row', { name: /1 Rp36.000 Rp21.000 Rp0 Rp100.000 Rp0 Rp0 Rp0 Rp136.000/ })).toBeVisible()
  await page.goto('/laporan/pembelian')
  await expect(page.getByRole('heading', { name: 'Laporan pembelian', level: 1 })).toBeVisible()
})

test('profit and loss: sales minus cost minus expenses', async ({ ownerPage: page, store }) => {
  await dayOfSales(store)
  await page.goto('/laporan/untung-rugi')
  await expect(page.getByRole('main')).toContainText(loose('Setelah biaya toko hari ini (Rp6.000): Rp15.000'))
  await expect(page.getByRole('main')).toContainText(loose('Untung setelah biaya toko (tanpa pajak) Rp15.000'))
  await page.getByRole('radio', { name: 'Bulan ini' }).click()
  await expect(page.getByRole('main')).toContainText(loose('Untung setelah biaya toko (tanpa pajak) Rp15.000'))
})

test('report PDF and CSV downloads', async ({ ownerPage: page, store }) => {
  await dayOfSales(store)
  await page.goto('/laporan/untung-rugi')
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Unduh PDF' }).click()])
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/)
  expect(readFileSync(await pdf.path()).subarray(0, 5).toString()).toBe('%PDF-')

  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Unduh CSV' }).click()])
  expect(csv.suggestedFilename()).toMatch(/\.csv$/)
  expect(readFileSync(await csv.path(), 'utf8')).toMatch(/36000|36\.000/)
})

test('sales and expenses chart by day', async ({ ownerPage: page, store }) => {
  await dayOfSales(store)
  await page.goto('/laporan/penjualan-pengeluaran')
  await expect(page.getByRole('row', { name: 'Total Rp36.000 Rp6.000' })).toBeVisible()
  await page.getByRole('radio', { name: 'Bulanan' }).click()
  await expect(page.getByRole('row', { name: /Total Rp36.000 Rp6.000/ })).toBeVisible()
})
