import { test, expect } from './support/fixtures'
import { expectFailure } from './support/ui'

test('staff: owner adds a cashier, pairs a till by code, the cashier signs in with the PIN and sells', async ({
  ownerPage: page,
  store,
  browser,
}) => {
  await store.product({ name: 'Kopi Susu', sellingPrice: 12000 })

  await page.goto('/staf/baru')
  await page.getByRole('textbox', { name: 'Nama' }).fill('Rina')
  await page.getByRole('textbox', { name: 'PIN', exact: true }).fill('246810')
  await page.getByRole('textbox', { name: 'Ketik PIN sekali lagi' }).fill('246810')
  await expect(page.getByRole('combobox', { name: 'Peran' })).toHaveText('Kasir')
  await page.getByRole('button', { name: 'Simpan', exact: true }).click()
  await expect(page.getByText('Rina').filter({ visible: true }).first()).toBeVisible()

  // A signed-out device asks for a pairing code; the owner types it in.
  const device = await browser.newContext()
  const till = await device.newPage()
  await till.goto('/kasir/masuk')
  await expect(till.getByRole('heading', { name: 'Pasang perangkat' })).toBeVisible()
  const code = (await till.getByText(/^\d{3} \d{3}$/).innerText()).replace(/\s/g, '')

  await page.goto('/staf/perangkat')
  await page.getByRole('button', { name: 'Pasang perangkat kasir' }).first().click()
  const pair = page.getByRole('dialog', { name: 'Pasang perangkat kasir' })
  await pair.getByRole('textbox', { name: 'Kode dari HP kasir' }).fill(code)
  await pair.getByRole('textbox', { name: 'Nama perangkat' }).fill('Tablet Kasir 1')
  await pair.getByRole('button', { name: 'Pasang' }).click()
  await expect(page.getByText('Tablet Kasir 1').filter({ visible: true }).first()).toBeVisible()

  // The till moves on by itself, then the cashier signs in with the PIN.
  await expect(till.getByRole('heading', { name: 'Perangkat terhubung' })).toBeVisible()
  await expect(till.getByText('Tablet Kasir 1 siap dipakai.')).toBeVisible()
  await till.getByRole('button', { name: 'Pilih nama dan masuk' }).click()
  await expect(till.getByRole('heading', { name: 'Siapa yang berjaga?' })).toBeVisible()
  await till.getByRole('button', { name: 'Rina' }).click()
  await expect(till.getByRole('heading', { name: 'Halo, Rina' })).toBeVisible()
  for (const d of '246810') await till.getByRole('button', { name: d, exact: true }).click()
  await expect(till.getByRole('status', { name: '6 angka dimasukkan' })).toBeVisible()
  await till.getByRole('button', { name: 'Masuk', exact: true }).click()
  await expect(till.getByText('Selamat bertugas, Rina.').first()).toBeVisible()

  // The cashier opens the session and sells; the sale is under the cashier's name.
  await expect(till.getByRole('heading', { name: 'Buka kasir hari ini' })).toBeVisible()
  await till.getByRole('textbox', { name: 'Uang di laci sekarang (boleh 0)' }).fill('50000')
  await till.getByRole('button', { name: 'Buka kasir' }).click()
  await till.getByRole('button', { name: 'Tambah Kopi Susu' }).first().click()
  await till.getByRole('button', { name: 'Lanjut ke pembayaran' }).click()
  await till.getByRole('dialog', { name: 'Pembayaran' }).getByRole('button', { name: 'Uang pas', exact: true }).click()
  await till.getByRole('dialog', { name: 'Pembayaran' }).getByRole('button', { name: /^Bayar/ }).click()
  await expect(till.getByRole('dialog', { name: 'Pembayaran berhasil' })).toBeVisible()
  const sale = (await store.api('GET', '/sales')).data[0]
  expect(sale).toMatchObject({ cashier: 'Rina', actorKind: 'cashier', total: 12000 })

  // A cashier holds sales.create only: no product admin, no staff screens.
  await till.goto('/staf')
  await expect(till.getByText(/tidak punya izin|Tidak ada akses|tidak bisa membuka/i).first()).toBeVisible()
  await device.close()
})

test('role: create a role with chosen permissions', async ({ ownerPage: page, store }) => {
  await page.goto('/staf/peran/baru')
  await page.getByRole('textbox', { name: 'Nama' }).fill('Gudang')
  await page.getByRole('switch', { name: 'Mengelola pemasok, pembelian dan hitung stok' }).click()
  await page.getByRole('switch', { name: 'Melihat laporan' }).click()
  await page.getByRole('button', { name: 'Simpan', exact: true }).click()
  await expect.poll(async () => {
    const roles = await store.api('GET', '/roles')
    const list = Array.isArray(roles) ? roles : roles.data
    return list.find((r: { name: string }) => r.name === 'Gudang')?.permissions?.sort()
  }).toEqual(['purchasing.manage', 'reports.view'])
})

test('staff: mismatched PIN confirmation is refused', async ({ ownerPage: page }) => {
  await page.goto('/staf/baru')
  await page.getByRole('textbox', { name: 'Nama' }).fill('Budi')
  await page.getByRole('textbox', { name: 'PIN', exact: true }).fill('135791')
  await page.getByRole('textbox', { name: 'Ketik PIN sekali lagi' }).fill('135792')
  await page.getByRole('button', { name: 'Simpan', exact: true }).click()
  await expectFailure(page, 'Gagal menambah staf', 'Beberapa isian belum benar. Periksa yang ditandai merah.')
  await expect(page.getByRole('textbox', { name: 'Ketik PIN sekali lagi' })).toHaveAttribute('aria-invalid', 'true')
})
