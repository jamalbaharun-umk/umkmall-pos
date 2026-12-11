import { test, expect } from './support/fixtures'

test.describe('till @phone', () => {
  test('cash sale: cart, quick cash, change, receipt, stock taken', async ({ ownerPage: page, store }) => {
    const p = await store.product({ name: 'Kopi Susu', sellingPrice: 12000, costPrice: 5000, stock: 10 })
    await store.openShift()
    await page.goto('/kasir')

    await page.getByRole('button', { name: 'Tambah Kopi Susu' }).first().click()
    await page.getByRole('button', { name: 'Tambah Kopi Susu' }).last().click()
    await expect(page.getByRole('textbox', { name: 'Jumlah Kopi Susu' })).toHaveValue('2')
    await expect(page.getByText('Rp24.000').first()).toBeVisible()

    await page.getByRole('button', { name: 'Lanjut ke pembayaran' }).click()
    const pay = page.getByRole('dialog', { name: 'Pembayaran' })
    await expect(pay.getByRole('radio', { name: 'Tunai' })).toBeChecked()
    for (const key of ['5', '0', '000']) await pay.getByRole('button', { name: key, exact: true }).click()
    await expect(pay.getByText('Kembalian Rp26.000')).toBeVisible()
    await pay.getByRole('button', { name: 'Bayar', exact: true }).click()

    const done = page.getByRole('dialog', { name: 'Pembayaran berhasil' })
    await expect(done.getByRole('heading', { name: 'Pembayaran dicatat' })).toBeVisible()
    await expect(done.getByRole('definition').filter({ hasText: 'Rp26.000' })).toBeVisible()
    await expect(done.getByRole('definition').filter({ hasText: '#1' })).toBeVisible()

    // The server took the stock and recorded the sale as the screen showed it.
    expect((await store.api('GET', `/stock/products/${p.id}`)).onHand).toBe(8)
    const list = await store.api('GET', '/sales')
    expect(list.data[0]).toMatchObject({ total: 24000 })

    await done.getByRole('button', { name: 'Transaksi baru' }).click()
    await expect(page.getByText('Keranjang masih kosong')).toBeVisible()
  })

  test('typed cash: short amount cannot be paid, exact amount can', async ({ ownerPage: page, store }) => {
    await store.product({ name: 'Roti Bakar', sellingPrice: 15000, stock: 5 })
    await store.openShift()
    await page.goto('/kasir')
    await page.getByRole('button', { name: 'Tambah Roti Bakar' }).first().click()
    await page.getByRole('button', { name: 'Lanjut ke pembayaran' }).click()
    const pay = page.getByRole('dialog', { name: 'Pembayaran' })
    for (const key of ['1', '000']) await pay.getByRole('button', { name: key, exact: true }).click()
    await expect(pay.getByRole('textbox', { name: 'Uang diterima' })).toHaveValue(/1[.]?000/)
    await pay.getByRole('button', { name: 'Bayar', exact: true }).click()
    await expect(pay.getByRole('alert')).toHaveText('Uang dibayar kurang dari jumlah yang harus dibayar')
    await expect(pay.getByText('Kurang Rp14.000')).toBeVisible()
    await pay.getByRole('button', { name: 'Uang pas', exact: true }).click()
    await pay.getByRole('button', { name: /^Bayar/ }).click()
    await expect(page.getByRole('dialog', { name: 'Pembayaran berhasil' })).toBeVisible()
  })

  test('product search narrows the grid', async ({ ownerPage: page, store }) => {
    await store.product({ name: 'Kopi Hitam' })
    await store.product({ name: 'Teh Tarik' })
    await store.openShift()
    await page.goto('/kasir')
    await expect(page.getByRole('button', { name: 'Tambah Teh Tarik' })).toBeVisible()
    await page.getByRole('searchbox', { name: 'Cari produk' }).fill('kopi')
    await expect(page.getByRole('button', { name: 'Tambah Kopi Hitam' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Tambah Teh Tarik' })).toHaveCount(0)
  })
})

test('receipt page and void with the owner PIN put the stock back', async ({ ownerPage: page, store }) => {
  const p = await store.product({ name: 'Kopi Susu', sellingPrice: 12000, stock: 10 })
  await store.openShift()
  await store.api('PUT', '/void-pin', { pin: '482913' })
  const sale = await store.api('POST', '/sales', { lines: [{ productId: p.id, qty: 2 }], paid: 30000 })
  expect((await store.api('GET', `/stock/products/${p.id}`)).onHand).toBe(8)

  await page.goto(`/kasir/struk/${sale.id}`)
  await expect(page.getByText('Kopi Susu').first()).toBeVisible()
  await expect(page.getByText('Rp24.000').first()).toBeVisible()

  await page.goto(`/kasir/riwayat/${sale.id}`)
  await expect(page.getByRole('heading', { name: 'Penjualan #1' })).toBeVisible()
  await page.getByRole('button', { name: 'Batalkan transaksi' }).click()
  const dialog = page.getByRole('dialog', { name: 'Batalkan transaksi #1?' })
  await dialog.getByRole('combobox', { name: /Alasan/ }).click()
  await page.getByRole('option').first().click()
  await dialog.getByRole('combobox', { name: 'Admin yang menyetujui' }).click()
  await page.getByRole('option').first().click()

  await dialog.getByRole('textbox', { name: 'PIN admin (6 angka)' }).fill('111111')
  await dialog.getByRole('button', { name: 'Batalkan transaksi' }).click()
  const failed = page.getByRole('dialog', { name: 'Gagal membatalkan struk' })
  await expect(failed.getByText('PIN yang dimasukkan tidak cocok.')).toBeVisible()
  await failed.getByRole('button', { name: 'Mengerti' }).click()
  expect((await store.api('GET', `/stock/products/${p.id}`)).onHand).toBe(8)

  await dialog.getByRole('textbox', { name: 'PIN admin (6 angka)' }).fill('482913')
  await dialog.getByRole('button', { name: 'Batalkan transaksi' }).click()
  await expect(page.getByText(/dibatalkan/i).first()).toBeVisible()
  await expect.poll(async () => (await store.api('GET', `/stock/products/${p.id}`)).onHand).toBe(10)
})

test.describe('till cart bar @phone', () => {
  test('phone: the purple bar counts the items and its pay half opens payment', async ({ ownerPage: page, store }, info) => {
    test.skip(info.project.name !== 'phone', 'the bar is for a phone')
    await store.product({ name: 'Es Teh', sellingPrice: 5000, stock: 10 })
    await store.openShift()
    await page.goto('/kasir')
    await page.getByRole('button', { name: 'Tambah Es Teh' }).first().click()
    await page.getByRole('button', { name: 'Tambah Es Teh' }).first().click()
    await expect(page.getByRole('button', { name: 'Lihat pesanan, 2 item' })).toBeVisible()
    await page.getByRole('button', { name: 'Bayar Rp10.000' }).click()
    await expect(page.getByRole('dialog', { name: 'Pembayaran' })).toBeVisible()
  })
})
