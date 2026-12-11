import { test, expect } from './support/fixtures'
import { onBill, tenantOf } from './support/payments'

// Plan 2026-12-11-006: the owner buys assistant credits with QRIS. The bill is UMKMall's own (payee `platform`), so
// this store has no account at the gateway and still gets its QR.
test('the owner buys credits with QRIS: QR, paid, receipt without PPN @phone', async ({ ownerPage: page, store }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const tenantId = await tenantOf(store.userId)

  await page.goto('/asisten/kuota')
  await expect(page.getByRole('heading', { level: 1, name: 'Beli kuota Asisten' })).toBeVisible()
  await expect(page.getByText('Belum ada pembelian kuota')).toBeVisible()
  await page.getByText('100 kredit').click()
  await page.getByRole('button', { name: 'Bayar Rp10.000 dengan QRIS' }).click()

  await expect(page.getByRole('heading', { name: 'Pindai QRIS untuk membayar' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Kode QRIS untuk membayar Rp10.000' })).toBeVisible()
  await expect(page.getByRole('timer')).toContainText('Berlaku')
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  expect(sideways).toBe(false)

  const waiting = (await store.api('GET', '/assistant/credits/purchases')).items[0]
  expect(waiting).toMatchObject({ status: 'awaiting_payment', amount: 10000, credits: 100 })
  await onBill(tenantId, `aicredit:${waiting.id}`, 'pay')
  await page.getByRole('button', { name: 'Cek pembayaran' }).click()
  await expect(page.getByText('Pembayaran diterima')).toBeVisible()
  await expect(page.getByRole('main')).toContainText('Kuota bertambah 100 kredit.')
  await page.getByRole('button', { name: 'Lihat struk' }).click()

  await expect(page.getByRole('heading', { level: 1, name: 'Struk pembelian kuota' })).toBeVisible()
  const main = page.getByRole('main')
  await expect(main).toContainText('Total dibayar')
  await expect(main).toContainText('Rp10.000')
  // UMKMall is not a PKP (owner, 2026-12-11): no tax lines on the receipt.
  await expect(main).not.toContainText('PPN')
  await expect(main).not.toContainText('DPP')
  expect((await store.api('GET', '/assistant/quota')).paidCredits).toBe(100)
  expect(errors).toEqual([])
})

test('a QR the owner cancels adds nothing, and "Buat QR baru" makes a new bill', async ({ ownerPage: page, store }) => {
  await page.goto('/asisten/kuota')
  await page.getByRole('button', { name: /^Bayar Rp/ }).click()
  await expect(page.getByRole('heading', { name: 'Pindai QRIS untuk membayar' })).toBeVisible()
  await page.getByRole('button', { name: 'Batalkan' }).click()
  await page.getByRole('button', { name: 'Buat QR baru' }).click()
  await expect(page.getByRole('heading', { name: 'Pindai QRIS untuk membayar' })).toBeVisible()
  const { items } = await store.api('GET', '/assistant/credits/purchases')
  expect(items.map((p: { status: string }) => p.status)).toEqual(['awaiting_payment', 'cancelled'])
  expect((await store.api('GET', '/assistant/quota')).paidCredits).toBe(0)
})
