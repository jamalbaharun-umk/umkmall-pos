import { test, expect } from './support/fixtures'
import { confirmAmount, loose } from './support/ui'

test('expense from the drawer lowers the drawer and appears in the list', async ({ ownerPage: page, store }) => {
  await store.openShift(100_000)
  await page.goto('/pengeluaran/baru')
  await page.getByRole('textbox', { name: 'Berapa rupiah?' }).fill('25000')
  await page.getByRole('button', { name: 'Listrik & air' }).click()
  await page.getByRole('textbox', { name: 'Catatan (boleh kosong)' }).fill('token listrik')
  await page.getByRole('button', { name: 'Simpan' }).click()
  await confirmAmount(page)
  await expect.poll(async () => (await store.api('GET', '/shifts')).data[0].expenses).toBe(25000)

  await page.goto('/pengeluaran')
  await expect(page.getByRole('main')).toContainText(loose('Total pengeluaran hari ini Rp25.000'))
  await page.getByRole('link', { name: /Listrik & air Dari laci .* token listrik −Rp25.000/ }).click()
  await expect(page.getByRole('main')).toContainText('token listrik')
})

test('expense outside the drawer does not touch the drawer', async ({ ownerPage: page, store }) => {
  await store.openShift(100_000)
  await page.goto('/pengeluaran/baru')
  await page.getByRole('textbox', { name: 'Berapa rupiah?' }).fill('1,5jt')
  await page.getByRole('button', { name: 'Sewa' }).click()
  await page.getByRole('radio', { name: 'Tidak' }).click()
  await page.getByRole('button', { name: 'Simpan' }).click()
  await expect(page.getByRole('dialog', { name: 'Periksa jumlahnya' })).toContainText('Uang di laci tidak berubah.')
  await confirmAmount(page)
  await expect.poll(async () => (await store.api('GET', '/expenses')).data?.[0]?.amount).toBe(1_500_000)
  expect((await store.api('GET', '/shifts')).data[0].expenses).toBe(0)
})

test('expense without an amount is refused on the form', async ({ ownerPage: page }) => {
  await page.goto('/pengeluaran/baru')
  await page.getByRole('button', { name: 'Gaji' }).click()
  await page.getByRole('button', { name: 'Simpan' }).click()
  await expect(page.getByRole('textbox', { name: 'Berapa rupiah?' })).toHaveAttribute('aria-invalid', 'true')
})
