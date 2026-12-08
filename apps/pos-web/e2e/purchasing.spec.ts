import { test, expect } from './support/fixtures'
import { choose, expectToast, loose } from './support/ui'
import type { Page } from '@playwright/test'

async function fillPurchase(page: Page, product: string, qty: string, price: string) {
  await page.goto('/pembelian/baru')
  await choose(page, page.getByRole('combobox', { name: 'Pemasok', exact: true }), 'CV Sumber Rejeki')
  await page.getByRole('combobox', { name: 'Produk baris 1' }).click()
  await page.getByRole('option', { name: new RegExp(product) }).click()
  await page.getByRole('textbox', { name: 'Jumlah baris 1' }).fill(qty)
  await page.getByRole('textbox', { name: 'Harga per pcs baris 1' }).fill(price)
}

test('purchase paid in full outside the drawer: stock goes in at the new cost', async ({ ownerPage: page, store }) => {
  const p = await store.product({ name: 'Gula Pasir', sellingPrice: 16000, costPrice: 13000, stock: 5 })
  await store.api('POST', '/suppliers', { name: 'CV Sumber Rejeki' })
  await fillPurchase(page, 'Gula Pasir', '10', '12500')
  await expect(page.getByRole('main')).toContainText(loose('Total Rp125.000'))
  await page.getByRole('button', { name: 'Lanjut ke pembayaran' }).click()
  await expect(page.getByRole('definition').first()).toHaveText('Rp125.000')
  await page.getByRole('radio', { name: 'Di luar laci' }).click()
  await page.getByRole('button', { name: 'Simpan, barang masuk' }).click()
  await expectToast(page, 'Pembelian dicatat dan lunas')
  await expect.poll(async () => (await store.api('GET', `/stock/products/${p.id}`)).onHand).toBe(15)

  await page.goto('/pembelian')
  const row = page.getByRole('row').filter({ hasText: 'CV Sumber Rejeki' })
  await expect(row).toContainText('PB-0001')
  await expect(row).toContainText('Lunas')
  await row.click()
  await expect(page.getByRole('main')).toContainText('Gula Pasir')
})

test('purchase paid later, then paid from its page', async ({ ownerPage: page, store }) => {
  await store.product({ name: 'Minyak Goreng', sellingPrice: 20000, costPrice: 17000, stock: 0 })
  await store.api('POST', '/suppliers', { name: 'CV Sumber Rejeki' })
  await fillPurchase(page, 'Minyak Goreng', '4', '17000')
  await page.getByRole('button', { name: 'Lanjut ke pembayaran' }).click()
  await page.getByRole('radio', { name: 'Bayar nanti' }).click()
  await page.getByRole('button', { name: 'Simpan, barang masuk' }).click()
  await expectToast(page, 'Pembelian dicatat, belum dibayar')

  await page.goto('/pembelian')
  await page.getByRole('row').filter({ hasText: 'CV Sumber Rejeki' }).click()
  await expect(page.getByRole('heading', { name: 'PB-0001 · CV Sumber Rejeki' })).toBeVisible()
  await expect(page.getByRole('main')).toContainText(loose('Belum dibayar Rp68.000'))
  await page.getByRole('button', { name: 'Bayar pemasok' }).click()
  const dialog = page.getByRole('dialog', { name: 'Bayar pemasok' })
  await dialog.getByRole('button', { name: 'Bayar semua' }).click()
  await dialog.getByRole('radio', { name: 'Di luar laci' }).click()
  await dialog.getByRole('button', { name: 'Catat pembayaran' }).click()
  await expectToast(page, 'Pembayaran Rp68.000 ke CV Sumber Rejeki tercatat')
  await expect(page.getByRole('main')).toContainText(loose('Belum dibayar Rp0'))
})
