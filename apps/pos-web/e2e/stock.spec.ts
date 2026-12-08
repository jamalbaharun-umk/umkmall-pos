import { test, expect } from './support/fixtures'

test('stock count: counted less than on hand, approved, stock replaced and history shows it', async ({ ownerPage: page, store }) => {
  const p = await store.product({ name: 'Sabun Cuci', stock: 20 })
  await page.goto('/stok-opname/baru')
  await page.getByRole('combobox', { name: 'Produk baris 1' }).click()
  await page.getByRole('option', { name: /Sabun Cuci/ }).click()
  await page.getByRole('textbox', { name: 'Jumlah dihitung baris 1' }).fill('17')
  await page.getByRole('textbox', { name: 'Alasan baris 1' }).fill('Rusak')
  await page.getByRole('button', { name: 'Simpan hasil hitung' }).click()
  await expect(page.getByRole('main')).toContainText('Sabun Cuci')
  await page.getByRole('button', { name: /Setujui/ }).first().click()
  const confirm = page.getByRole('dialog')
  if (await confirm.isVisible().catch(() => false)) await confirm.getByRole('button', { name: /Setujui/ }).last().click()
  await expect.poll(async () => (await store.api('GET', `/stock/products/${p.id}`)).onHand).toBe(17)

  await page.goto(`/catalog/products/${p.id}`)
  await expect(page.getByRole('tabpanel', { name: 'Riwayat stok' })).toContainText('-3')
})

test('stock count: fill the list with every stocked product at once', async ({ ownerPage: page, store }) => {
  await store.product({ name: 'Kecap Manis', stock: 8 })
  await store.product({ name: 'Saus Sambal', stock: 6 })
  await page.goto('/stok-opname/baru')
  await page.getByRole('button', { name: 'Isi daftar' }).click()
  await expect(page.getByRole('combobox', { name: 'Produk baris 1' })).toHaveText('Kecap Manis')
  await expect(page.getByRole('combobox', { name: 'Produk baris 2' })).toHaveText('Saus Sambal')
  await expect(page.getByRole('row', { name: /Di sistem: 8 PCS/ })).toBeVisible()
})
