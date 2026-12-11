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

// Design 75: the till asks for a menu item's choices before the line is added, and keeps the note with the line.
test('the till asks for the required choice, adds its price and keeps the note @phone', async ({
  ownerPage: page,
  store,
}) => {
  const mie = await store.product({ name: 'Mie Ayam', sellingPrice: 15000, type: 'non_stock', stock: 0 })
  const level = await store.api('POST', '/catalog/option-groups', {
    name: 'Level pedas',
    minSelect: 1,
    maxSelect: 1,
    options: [
      { name: 'Level 0', price: 0 },
      { name: 'Level 5', price: 1000 },
    ],
  })
  await store.api('PUT', `/catalog/products/${mie.id}/option-groups`, { groupIds: [level.id] })
  await store.api('PUT', '/restaurant/settings', { enabled: true })
  await store.openShift()
  await page.goto('/kasir')

  await page.getByRole('button', { name: 'Tambah Mie Ayam' }).first().click()
  const sheet = page.getByRole('dialog', { name: 'Mie Ayam' })
  await sheet.getByRole('button', { name: 'Tambah ke keranjang Rp15.000' }).click()
  await expect(sheet.getByRole('alert')).toHaveText('Pilih level pedas dulu.')

  await sheet.getByText('Level 5', { exact: true }).click()
  await expect(sheet.getByRole('radio', { name: /Level 5/ })).toBeChecked()
  await sheet.getByRole('textbox', { name: 'Catatan' }).fill('tanpa sayur')
  await sheet.getByRole('button', { name: 'Tambah ke keranjang Rp16.000' }).click()
  await expect(sheet).toBeHidden()
  await expect(page.getByText('Catatan: tanpa sayur')).toBeVisible()
  await expect(page.getByText('Rp16.000').first()).toBeVisible()

  await page.getByRole('button', { name: 'Lanjut ke pembayaran' }).click()
  const pay = page.getByRole('dialog', { name: 'Pembayaran' })
  await pay.getByRole('button', { name: 'Uang pas', exact: true }).click()
  await pay.getByRole('button', { name: /^Bayar/ }).click()
  await expect(page.getByRole('dialog', { name: 'Pembayaran berhasil' })).toBeVisible()

  // pos-api priced the choice again and kept it with the note.
  const sale = (await store.api('GET', '/sales')).data[0]
  expect(sale.total).toBe(16000)
  const detail = await store.api('GET', `/sales/${sale.id}`)
  expect(detail.lines[0]).toMatchObject({ note: 'tanpa sayur' })
  expect(JSON.stringify(detail.lines[0])).toContain('Level 5')
})
