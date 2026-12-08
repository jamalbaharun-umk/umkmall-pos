import { test, expect } from './support/fixtures'
import { expectToast, loose } from './support/ui'

test('drawer cash: add money and take money out with a reason', async ({ ownerPage: page, store }) => {
  await store.openShift(100_000)
  await page.goto('/kasir/kas-laci')
  await expect(page.getByText('Rp100.000').first()).toBeVisible()

  await page.getByRole('button', { name: '+ Tambah uang' }).click()
  let dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').first().fill('50000')
  await expect(dialog.getByRole('alert')).toContainText('menjadi Rp150.000')
  await dialog.getByRole('button', { name: 'Tambah modal laci' }).click()
  await dialog.getByRole('button', { name: 'Catat uang masuk' }).click()
  await expect(page.getByText('Rp150.000').first()).toBeVisible()

  await page.getByRole('button', { name: '− Ambil uang' }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').first().fill('20000')
  await dialog.getByRole('button', { name: 'Setor ke bank' }).click()
  await dialog.getByRole('button', { name: 'Lanjut' }).click()
  await page.getByRole('button', { name: /Ambil|Catat|Ya/ }).last().click()
  await expect(page.getByText('Rp130.000').first()).toBeVisible()
})

test('close the day: counted cash short, reason, money stays in the drawer, session closed', async ({ ownerPage: page, store }) => {
  const p = await store.product({ sellingPrice: 10000, costPrice: 2000 })
  await store.openShift(100_000)
  await store.api('POST', '/sales', { lines: [{ productId: p.id, qty: 2 }], paid: 20000 })
  await page.goto('/kasir/tutup')
  await expect(page.getByRole('definition').nth(0)).toHaveText('Rp20.000')
  await expect(page.getByRole('definition').nth(1)).toHaveText('Rp16.000')
  await page.getByRole('textbox', { name: 'Uang di laci (hitungan Anda)' }).fill('115000')
  await page.getByRole('button', { name: 'Lanjut' }).click()
  await expect(page.getByRole('main')).toContainText(loose('Harusnya ada Rp120.000'))
  await expect(page.getByRole('main')).toContainText(loose('Kurang Rp5.000'))
  await expect(page.getByRole('alert')).toHaveText('Pilih alasan selisih')
  await page.getByRole('button', { name: 'Salah hitung' }).click()
  await page.getByRole('button', { name: 'Lanjut' }).click()
  await expect(page.getByRole('button', { name: 'Simpan di laci' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('switch', { name: 'Kirim ringkasan ke WhatsApp' }).click()
  await page.getByRole('button', { name: 'Tutup hari' }).click()
  const confirm = page.getByRole('dialog', { name: 'Tutup hari?' })
  await expect(confirm).toContainText('Tinggal di laci untuk besok Rp115.000')
  await confirm.getByRole('button', { name: 'Tutup hari' }).click()
  await expectToast(page, /.+/)
  await expect
    .poll(async () => (await store.api('GET', '/shifts')).data[0])
    .toMatchObject({ countedCash: 115000, expectedCash: 120000, differenceReason: expect.anything(), closedAt: expect.any(String) })
})

test('session history lists a closed session and opens its detail', async ({ ownerPage: page, store }) => {
  await store.openShift(50_000)
  await store.api('POST', '/shifts/current/close', { countedCash: 50_000 })
  await page.goto('/kasir/shift')
  await page.getByRole('link').filter({ hasText: /Rp50.000|Lihat|Detail/ }).first().click()
  await expect(page.getByText('Rp50.000').first()).toBeVisible()
})
