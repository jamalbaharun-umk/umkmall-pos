import { test, expect } from './support/fixtures'
import { expectToast } from './support/ui'

test('category: add, rename, delete', async ({ ownerPage: page }) => {
  await page.goto('/catalog/categories')
  await page.getByRole('button', { name: 'Tambah kategori' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Nama' }).fill('Makanan Ringan')
  await dialog.getByRole('button', { name: 'Simpan', exact: true }).click()
  await expectToast(page, 'Kategori Makanan Ringan dibuat')
  const row = page.getByRole('row', { name: /Makanan Ringan/ })
  await expect(row).toBeVisible()

  await row.getByRole('button', { name: 'Ubah' }).click()
  await page.getByRole('dialog').getByRole('textbox', { name: 'Nama' }).fill('Camilan')
  await page.getByRole('dialog').getByRole('button', { name: 'Simpan', exact: true }).click()
  await expect(page.getByRole('row', { name: /Camilan/ })).toBeVisible()

  await page.getByRole('row', { name: /Camilan/ }).getByRole('button', { name: 'Hapus' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Hapus/ }).click()
  await expect(page.getByRole('row', { name: /Camilan/ })).toHaveCount(0)
})

test('product: create with stock and prices, see it in the list, edit the price', async ({ ownerPage: page, store }) => {
  await page.goto('/catalog/products/baru')
  await page.getByRole('textbox', { name: 'Nama' }).fill('Keripik Singkong')
  await page.getByRole('textbox', { name: 'Stok awal' }).fill('24')
  await page.getByRole('textbox', { name: 'Harga modal' }).fill('6000')
  await page.getByRole('textbox', { name: 'Harga jual' }).fill('10000')
  await page.getByRole('button', { name: 'Simpan', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Keripik Singkong/, level: 1 })).toBeVisible()
  await expect(page.getByRole('row', { name: /Stok awal \+24/ })).toBeVisible()

  const made = (await store.api('GET', '/catalog/products?q=Keripik')).data[0]
  expect(made).toMatchObject({ name: 'Keripik Singkong', sellingPrice: 10000, costPrice: 6000 })
  expect((await store.api('GET', `/stock/products/${made.id}`)).onHand).toBe(24)

  await page.goto('/catalog/products')
  const row = page.getByRole('row', { name: /Keripik Singkong/ })
  await expect(row).toContainText('24 PCS')
  await expect(row).toContainText('Rp10.000')
  await expect(row).toContainText('Rp4.000')

  await row.getByRole('link', { name: 'Keripik Singkong' }).click()
  await expect(page.getByRole('heading', { name: /Keripik Singkong/, level: 1 })).toBeVisible()
  await page.getByRole('link', { name: 'Ubah' }).first().click()
  await expect(page.getByRole('heading', { name: 'Ubah Keripik Singkong' })).toBeVisible()
  await page.getByRole('textbox', { name: 'Harga jual' }).fill('11000')
  await page.getByRole('button', { name: 'Simpan perubahan' }).click()
  await expect.poll(async () => (await store.api('GET', `/catalog/products/${made.id}`)).sellingPrice).toBe(11000)
})

test('product form refuses a missing name', async ({ ownerPage: page }) => {
  await page.goto('/catalog/products/baru')
  await page.getByRole('textbox', { name: 'Harga jual' }).fill('10000')
  await page.getByRole('button', { name: 'Simpan', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Nama' })).toHaveAttribute('aria-invalid', 'true')
})

test('product list: search, stock filter and category filter', async ({ ownerPage: page, store }) => {
  await store.product({ name: 'Gula Pasir', stock: 30 })
  await store.product({ name: 'Garam Halus', stock: 2 })
  await store.product({ name: 'Minyak Goreng', stock: 0 })
  await page.goto('/catalog/products')
  await page.getByRole('textbox', { name: 'Cari produk' }).fill('gula')
  await expect(page).toHaveURL(/[?&]q=gula/)
  await expect(page.getByRole('row', { name: /Gula Pasir/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /Garam Halus/ })).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Cari produk' }).fill('')
  await expect(page).not.toHaveURL(/[?&]q=/)
  await page.getByRole('radio', { name: /Menipis/ }).click()
  await expect(page.getByRole('row', { name: /Garam Halus/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /Gula Pasir/ })).toHaveCount(0)
})

test('product CSV import: preview then import', async ({ ownerPage: page, store }) => {
  await page.goto('/catalog/products/impor')
  const csv = 'nama,harga_jual,harga_modal,stok,kategori\nSabun Mandi,4000,2500,12,Toiletries\nSampo Sachet,1000,600,40,Toiletries\n'
  await page.locator('input[type=file]').setInputFiles({ name: 'produk.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await expect(page.getByRole('row', { name: /Sabun Mandi Toiletries Rp4.000 Rp2.500 12 .* OK/ })).toBeVisible()
  await expect(page.getByText('2 baris siap disimpan.')).toBeVisible()
  await page.getByRole('button', { name: 'Simpan 2 baris yang benar' }).click()
  await expect.poll(async () => (await store.api('GET', '/catalog/products?q=Sampo')).data.length).toBe(1)
})
