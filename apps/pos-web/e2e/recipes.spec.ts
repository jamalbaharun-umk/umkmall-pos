import { test, expect } from './support/fixtures'

test('recipe: portion cost from ingredients, then a production run moves the stock', async ({ ownerPage: page, store }) => {
  const kopi = await store.product({ name: 'Bubuk Kopi', type: 'ingredient', sellingPrice: 1, costPrice: 200, stock: 1000 })
  const susu = await store.product({ name: 'Susu Cair', type: 'ingredient', sellingPrice: 1, costPrice: 20, stock: 5000 })
  const es = await store.product({ name: 'Es Kopi Susu', sellingPrice: 18000, costPrice: 0, stock: 0 })

  await page.goto('/resep/baru')
  await page.getByRole('combobox', { name: 'Produk' }).click()
  await page.getByRole('option', { name: /Es Kopi Susu/ }).click()
  await page.getByRole('combobox', { name: 'Bahan 1' }).click()
  await page.getByRole('option', { name: /Bubuk Kopi/ }).click()
  await page.getByRole('textbox', { name: /Dipakai berapa/ }).first().fill('15')
  await page.getByRole('button', { name: 'Tambah bahan', exact: true }).click()
  await page.getByRole('combobox', { name: 'Bahan 2' }).click()
  await page.getByRole('option', { name: /Susu Cair/ }).click()
  await page.getByRole('textbox', { name: /Dipakai berapa/ }).nth(1).fill('100')
  await page.getByRole('button', { name: 'Simpan resep' }).click()
  // 15 × Rp200 + 100 × Rp20 = Rp5.000 per portion.
  await expect(page.getByRole('main')).toContainText('Rp5.000')

  await page.goto('/produksi/baru')
  await page.getByRole('combobox').first().click()
  await page.getByRole('option', { name: /Es Kopi Susu/ }).click()
  await page.getByRole('textbox').first().fill('4')
  await page.getByRole('button', { name: /Simpan|Catat/ }).last().click()
  await expect.poll(async () => (await store.api('GET', `/stock/products/${es.id}`)).onHand).toBe(4)
  expect((await store.api('GET', `/stock/products/${kopi.id}`)).onHand).toBe(940)
  expect((await store.api('GET', `/stock/products/${susu.id}`)).onHand).toBe(4600)
})
