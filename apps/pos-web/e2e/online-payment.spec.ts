import { test, expect, type Store } from './support/fixtures'
import { onBill, seedActiveMerchant, tenantOf } from './support/payments'
import type { Locator, Page } from '@playwright/test'

async function qrisShop(store: Store) {
  const tenantId = await tenantOf(store.userId)
  await seedActiveMerchant(tenantId)
  const p = await store.product({ name: 'Kopi Susu', sellingPrice: 12000, stock: 10 })
  await store.api('POST', '/payment-methods', { name: 'QRIS Dinamis', kind: 'online', gatewayMethod: 'fake_qris' })
  await store.openShift(100_000)
  return { tenantId, productId: p.id }
}

async function showQr(page: Page) {
  await page.goto('/kasir')
  await page.getByRole('button', { name: 'Tambah Kopi Susu' }).first().click()
  await page.getByRole('button', { name: 'Lanjut ke pembayaran' }).click()
  const pay = page.getByRole('dialog', { name: 'Pembayaran' })
  await pay.getByRole('radio', { name: 'QRIS Dinamis' }).click()
  await pay.getByRole('button', { name: 'Tampilkan kode QR' }).click()
  const waiting = page.getByRole('dialog', { name: 'Menunggu pembayaran' })
  await expect(waiting.getByRole('img', { name: 'Kode QRIS pembayaran' })).toBeVisible()
  await expect(waiting.getByRole('heading', { name: 'Rp12.000' })).toBeVisible()
  await expect(waiting.getByRole('timer')).toContainText('Sisa waktu')
  return waiting
}

test('QRIS sale waits for the customer, the gateway reports paid, the screen completes the sale', async ({ ownerPage: page, store }) => {
  const { tenantId, productId } = await qrisShop(store)
  const waiting = await showQr(page)
  const sale = (await store.api('GET', '/sales?status=awaiting_payment')).data[0]
  expect(sale).toMatchObject({ status: 'awaiting_payment', total: 12000 })
  // Stock is taken while the sale waits.
  expect((await store.api('GET', `/stock/products/${productId}`)).onHand).toBe(9)

  await onBill(tenantId, sale.id, 'pay')
  await waiting.getByRole('button', { name: 'Cek status pembayaran' }).click()
  await expect(page.getByRole('dialog').getByText('Struk #1 (tadi M1)')).toBeVisible()
  await expect.poll(async () => (await store.api('GET', '/sales')).data[0]).toMatchObject({ status: 'completed', receiptNumber: 1 })
})

test('QRIS sale switched to cash: the bill is closed and the sale is paid in cash', async ({ ownerPage: page, store }) => {
  await qrisShop(store)
  const waiting = await showQr(page)
  await waiting.getByRole('button', { name: 'Ganti ke tunai' }).click()
  await expect(page.getByRole('heading', { name: 'Ganti ke tunai?' })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Uang pas', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Terima uang tunai' }).click()
  await expect(page.getByRole('heading', { name: /Pembayaran (dicatat|berhasil)/ }).first()).toBeVisible()
  const sale = (await store.api('GET', '/sales')).data[0]
  expect(sale).toMatchObject({ status: 'completed', methodName: 'Tunai', total: 12000 })
})

test('QRIS sale cancelled while waiting puts the stock back', async ({ ownerPage: page, store }) => {
  const { productId } = await qrisShop(store)
  const waiting = await showQr(page)
  // Regression: on a desktop the three actions were one row wider than the dialog, and this button sat outside it.
  const cancel = waiting.getByRole('button', { name: 'Batalkan pembayaran' })
  await expectInside(cancel, waiting)
  await cancel.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Batalkan pembayaran' }).last().click()
  await expect.poll(async () => (await store.api('GET', `/stock/products/${productId}`)).onHand).toBe(10)
  expect((await store.api('GET', '/sales?status=awaiting_payment')).data).toHaveLength(0)
})

test('Pembayaran Online screen shows the active account and its methods', async ({ ownerPage: page, store }) => {
  await seedActiveMerchant(await tenantOf(store.userId))
  await page.goto('/pengaturan/pembayaran-online')
  await expect(page.getByRole('main')).toContainText(/Aktif/)
  await expect(page.getByRole('main')).toContainText(/QRIS/)
})

/** Every action of a dialog lies inside it (and so above the overlay that blocks the page behind). */
async function expectInside(el: Locator, container: Locator) {
  const [a, b] = [await el.boundingBox(), await container.boundingBox()]
  expect(a && b, 'both drawn').toBeTruthy()
  expect(a!.x).toBeGreaterThanOrEqual(b!.x - 1)
  expect(a!.x + a!.width).toBeLessThanOrEqual(b!.x + b!.width + 1)
}
