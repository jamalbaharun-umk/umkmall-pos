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

// Design 75, screens 1 and 2: the owner builds a group on the product page; the till then asks it.
test('the owner adds a required group to a menu item and can take it off again @phone', async ({
  ownerPage: page,
  store,
}) => {
  const kopi = await store.product({ name: 'Es Kopi Susu', sellingPrice: 18000, type: 'non_stock', stock: 0 })
  await store.api('PUT', '/restaurant/settings', { enabled: true })
  await page.goto(`/catalog/products/${kopi.id}`)

  await expect(page.getByText('Belum ada grup pilihan. Menu ini langsung masuk keranjang.')).toBeVisible()
  await page.getByRole('button', { name: 'Tambah grup pilihan' }).click()
  const editor = page.getByRole('dialog', { name: 'Grup pilihan baru' })
  await editor.getByRole('button', { name: 'Simpan grup' }).click()
  await expect(editor.getByText('Isi nama grup, contoh: Level manis')).toBeVisible()

  await editor.getByRole('textbox', { name: 'Nama grup' }).fill('Level manis')
  await editor.getByRole('switch', { name: /Wajib dipilih/ }).click()
  await editor.getByRole('textbox', { name: 'Pilihan 1' }).fill('Normal')
  await editor.getByRole('textbox', { name: 'Pilihan 2' }).fill('Kurang manis')
  await editor.getByRole('button', { name: 'Tambah pilihan' }).click()
  await editor.getByRole('textbox', { name: 'Pilihan 3' }).fill('Extra manis')
  await editor.getByRole('textbox', { name: 'Harga tambahan' }).nth(2).fill('2000')
  await editor.getByRole('button', { name: 'Simpan grup' }).click()
  await expectToast(page, 'Pilihan menu disimpan')
  await expect(page.getByText('Pilih 1, wajib · 3 pilihan')).toBeVisible()

  const menu = await store.api('GET', '/catalog/option-groups')
  const group = menu.groups.find((g: { name: string }) => g.name === 'Level manis')
  expect(group).toMatchObject({ minSelect: 1, maxSelect: 1 })
  expect(group.options.map((o: { price: number }) => o.price)).toEqual([0, 0, 2000])
  expect(menu.products[kopi.id]).toEqual([group.id])

  await page.getByRole('button', { name: 'Lepas' }).click()
  await page.getByRole('dialog', { name: 'Lepas Level manis dari Es Kopi Susu?' }).getByRole('button', { name: 'Lepas' }).click()
  await expectToast(page, 'Pilihan menu disimpan')
  await expect(page.getByText('Belum ada grup pilihan. Menu ini langsung masuk keranjang.')).toBeVisible()
  expect((await store.api('GET', '/catalog/option-groups')).products[kopi.id] ?? []).toEqual([])
})

// Design 75 screen 3: a sold-out choice is named as such and cannot be picked.
test('a sold-out choice shows as Habis and is not offered @phone', async ({ ownerPage: page, store }) => {
  const kopi = await store.product({ name: 'Es Kopi Susu', sellingPrice: 18000, type: 'non_stock', stock: 0 })
  const tambahan = await store.api('POST', '/catalog/option-groups', {
    name: 'Tambahan',
    minSelect: 0,
    maxSelect: 2,
    options: [
      { name: 'Extra shot', price: 4000 },
      { name: 'Susu oat', price: 5000, isActive: false },
    ],
  })
  await store.api('PUT', `/catalog/products/${kopi.id}/option-groups`, { groupIds: [tambahan.id] })
  await store.api('PUT', '/restaurant/settings', { enabled: true })
  await store.openShift()
  await page.goto('/kasir')

  await page.getByRole('button', { name: 'Tambah Es Kopi Susu' }).first().click()
  const sheet = page.getByRole('dialog', { name: 'Es Kopi Susu' })
  await expect(sheet.getByText('Habis: Susu oat')).toBeVisible()
  await expect(sheet.getByRole('checkbox', { name: /Extra shot/ })).toHaveCount(1)
  await expect(sheet.getByRole('checkbox', { name: /Susu oat/ })).toHaveCount(0)
  await expect(sheet.getByRole('radio', { name: /Susu oat/ })).toHaveCount(0)
})
