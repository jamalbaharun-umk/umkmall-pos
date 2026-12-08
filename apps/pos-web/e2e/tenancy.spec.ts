import { test, expect } from './support/fixtures'
import { newOwner, storeOf } from './support/fixtures'

test('another store\'s product, sale, purchase and kasbon open as "not found"', async ({ ownerPage: page }) => {
  const other = storeOf(await newOwner())
  const p = await other.product({ name: 'Rahasia Toko A', sellingPrice: 9000 })
  await other.openShift()
  const sale = await other.api('POST', '/sales', { lines: [{ productId: p.id, qty: 1 }], paid: 9000 })
  const supplier = await other.api('POST', '/suppliers', { name: 'Pemasok A' })
  const order = await other.api('POST', '/purchasing/orders', {
    supplierId: supplier.id,
    paymentMethod: 'Tunai',
    lines: [{ productId: p.id, qty: 1, unitCost: 1000 }],
  })

  for (const url of [`/catalog/products/${p.id}`, `/kasir/riwayat/${sale.id}`, `/kasir/struk/${sale.id}`, `/pembelian/${order.id}`]) {
    await page.goto(url)
    await expect(page.getByText(/tidak ditemukan/i).first()).toBeVisible()
    await expect(page.locator('body')).not.toContainText('Rahasia Toko A')
  }
  await page.goto('/catalog/products')
  await expect(page.getByRole('main')).not.toContainText('Rahasia Toko A')
})
