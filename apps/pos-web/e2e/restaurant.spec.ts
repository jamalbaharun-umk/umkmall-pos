import { test, expect } from './support/fixtures'
import { expectToast } from './support/ui'

// UMK-2385 design 74: Pengaturan > Mode restoran and the dashboard card "Siapkan toko makan minum".

test('the owner turns Restaurant mode on, turns a feature off, and the dashboard lists the steps @phone', async ({
  ownerPage: page,
  store,
}) => {
  await page.goto('/pengaturan/mode-restoran')
  await expect(page.getByRole('heading', { name: 'Mode restoran', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: 'Nyalakan' }).click()
  await expectToast(page, 'Mode restoran menyala')

  await page.getByRole('switch', { name: /Paket/ }).click()
  await expectToast(page, 'Paket mati')
  expect((await store.api('GET', '/restaurant/settings')).bundles).toBe(false)

  await page.getByRole('button', { name: 'Bungkus' }).click()
  await expectToast(page, 'Pilihan awal: Bungkus')
  expect((await store.api('GET', '/restaurant/settings')).defaultOrderType).toBe('takeaway')

  await page.goto('/')
  await expect(page.getByText('Siapkan toko makan minum')).toBeVisible()
  // The order type was chosen above: one of five steps is done.
  await expect(page.getByText('4 dari 5 langkah belum selesai')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Mulai dari pilihan menu' })).toBeVisible()
})
