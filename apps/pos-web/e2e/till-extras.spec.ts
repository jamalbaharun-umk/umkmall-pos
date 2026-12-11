import { test, expect } from './support/fixtures'
import { expectToast } from './support/ui'

test.describe('till extras @phone', () => {
  test('opening the day from the till with the counted drawer cash', async ({ ownerPage: page, store }) => {
    await store.product({ name: 'Kopi Susu', sellingPrice: 12000 })
    await page.goto('/kasir')
    await expect(page.getByRole('heading', { name: 'Buka kasir hari ini' })).toBeVisible()
    await page.getByRole('textbox', { name: 'Uang di laci sekarang (boleh 0)' }).fill('150rb')
    await page.getByRole('button', { name: 'Buka kasir' }).click()
    await expect(page.getByRole('button', { name: 'Tambah Kopi Susu' }).first()).toBeVisible()
    await expect.poll(async () => (await store.api('GET', '/shifts')).data[0]?.openingCash).toBe(150_000)
  })

  test('hold a cart, serve someone else, then bring the held cart back', async ({ ownerPage: page, store }) => {
    await store.product({ name: 'Kopi Susu', sellingPrice: 12000 })
    await store.product({ name: 'Roti Bakar', sellingPrice: 15000 })
    await store.openShift()
    await page.goto('/kasir')
    await page.getByRole('button', { name: 'Tambah Kopi Susu' }).first().click()
    await page.getByRole('button', { name: 'Tahan keranjang' }).click()
    await expectToast(page, 'Keranjang 1 ditahan')
    await expect(page.getByText('Keranjang masih kosong')).toBeVisible()

    await page.getByRole('button', { name: 'Tambah Roti Bakar' }).first().click()
    await page.getByRole('button', { name: 'Lanjut ke pembayaran' }).click()
    await page.getByRole('dialog', { name: 'Pembayaran' }).getByRole('button', { name: 'Bayar uang pas' }).click()
    await page.getByRole('dialog', { name: 'Pembayaran berhasil' }).getByRole('button', { name: 'Transaksi baru' }).click()

    await page.getByRole('button', { name: 'Keranjang ditahan (1)' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /Buka|Lanjutkan|Ambil/ }).first().click()
    await expect(page.getByRole('textbox', { name: 'Jumlah Kopi Susu' })).toHaveValue('1')
  })

  test('line discount in rupiah lowers the total', async ({ ownerPage: page, store }) => {
    await store.product({ name: 'Kopi Susu', sellingPrice: 20000 })
    await store.openShift()
    await page.goto('/kasir')
    await page.getByRole('button', { name: 'Tambah Kopi Susu' }).first().click()
    await page.getByRole('button', { name: 'Beri diskon Kopi Susu' }).click()
    const dialog = page.getByRole('dialog', { name: 'Beri diskon · Kopi Susu' })
    await dialog.getByRole('radio', { name: 'Rupiah' }).click()
    await dialog.getByRole('textbox', { name: 'Diskon' }).fill('5000')
    await expect(dialog.getByRole('definition').last()).toHaveText('Rp15.000')
    await dialog.getByRole('button', { name: 'Terapkan' }).click()
    await expect(page.getByRole('complementary', { name: 'Rincian pesanan' }).getByRole('definition').last()).toHaveText('Rp15.000')
  })
})

test('a discount over 30% in a store with staff asks for a PIN, and the owner\'s PIN approves it', async ({ ownerPage: page, store }) => {
  await store.product({ name: 'Kopi Susu', sellingPrice: 20000 })
  const role = await store.api('POST', '/roles', { name: 'Kasir pagi', permissions: ['sales.create'] })
  await store.api('POST', '/staff', { name: 'Sari', pin: '246810', roleIds: [role.id] })
  await store.api('PUT', '/void-pin', { pin: '482913' })
  await store.openShift()
  await page.goto('/kasir')
  await page.getByRole('button', { name: 'Tambah Kopi Susu' }).first().click()
  await page.getByRole('button', { name: 'Beri diskon Kopi Susu' }).click()
  const dialog = page.getByRole('dialog', { name: 'Beri diskon · Kopi Susu' })
  await dialog.getByRole('textbox', { name: 'Diskon' }).fill('40')
  await expect(dialog).toContainText('Lebih dari 30% meminta PIN admin.')
  await dialog.getByRole('button', { name: 'Minta PIN admin' }).click()
  const pin = page.getByRole('dialog', { name: 'PIN admin' })
  await pin.getByRole('combobox', { name: 'Admin yang menyetujui' }).click()
  await page.getByRole('option').first().click()
  await pin.getByRole('textbox', { name: 'PIN admin (6 angka)' }).fill('482913')
  await pin.getByRole('button', { name: 'Setujui diskon' }).click()
  await expect(page.getByRole('complementary', { name: 'Rincian pesanan' }).getByRole('definition').last()).toHaveText('Rp12.000')
})
