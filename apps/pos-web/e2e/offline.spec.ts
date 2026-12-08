import { test, expect } from './support/fixtures'

test('a cash sale without signal is kept on the device and sent when the signal returns @phone', async ({ ownerPage: page, store, context }) => {
  const p = await store.product({ name: 'Kopi Susu', sellingPrice: 20000, stock: 10 })
  await store.openShift()
  await page.goto('/kasir')
  await expect(page.getByRole('button', { name: 'Tambah Kopi Susu' }).first()).toBeVisible()

  await context.setOffline(true)
  await page.getByRole('button', { name: 'Tambah Kopi Susu' }).first().click()
  await page.getByRole('button', { name: 'Lanjut ke pembayaran' }).click()
  const pay = page.getByRole('dialog', { name: 'Pembayaran' })
  await pay.getByRole('button', { name: 'Uang pas', exact: true }).click()
  await pay.getByRole('button', { name: /^Bayar/ }).click()
  await expect(pay.getByText(/Tidak ada sinyal\. Penjualan ini bisa disimpan di HP/)).toBeVisible()
  await pay.getByRole('button', { name: 'Simpan tanpa sinyal' }).click()
  await expect(page.getByRole('region', { name: /Notifications/ })).toContainText('Penjualan disimpan di HP.')
  await expect(page.getByText(/belum terkirim/i).filter({ visible: true }).first()).toBeVisible()
  expect((await store.api('GET', '/sales')).data).toHaveLength(0)

  await context.setOffline(false)
  await expect.poll(async () => (await store.api('GET', '/sales')).data.length, { timeout: 30_000 }).toBe(1)
  expect((await store.api('GET', `/stock/products/${p.id}`)).onHand).toBe(9)
})
