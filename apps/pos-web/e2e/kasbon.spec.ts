import { test, expect } from './support/fixtures'
import { expectToast, loose } from './support/ui'

test('kasbon sale at the till, then an instalment and full payment from Kasbon pelanggan', async ({ ownerPage: page, store }) => {
  const p = await store.product({ name: 'Kopi Susu', sellingPrice: 12000, stock: 20 })
  await store.api('POST', '/payment-methods', { name: 'Kasbon', kind: 'credit' })
  await store.api('POST', '/members', { name: 'Bu Rina', phone: '081234567890' })
  await store.openShift()

  await page.goto('/kasir')
  await page.getByRole('button', { name: 'Tambah Kopi Susu' }).first().click()
  await page.getByRole('textbox', { name: 'Jumlah Kopi Susu' }).fill('3')
  await page.getByRole('button', { name: 'Pilih pelanggan' }).click()
  await page.getByRole('dialog', { name: 'Pilih pelanggan' }).getByText('Bu Rina').click()
  await page.getByRole('button', { name: 'Lanjut ke pembayaran' }).click()
  const pay = page.getByRole('dialog', { name: 'Pembayaran' })
  await pay.getByRole('radio', { name: 'Kasbon' }).click()
  await expect(pay.getByRole('definition').first()).toHaveText('Rp36.000')
  await expect(pay.getByText('Jatuh tempo 14 hari.')).toBeVisible()
  await pay.getByRole('button', { name: 'Simpan kasbon' }).click()
  await expect(page.getByRole('dialog', { name: /berhasil|dicatat/i })).toBeVisible()

  await page.goto('/piutang')
  await expect(page.getByRole('main')).toContainText(loose('Sisa kasbon belum lunas Rp36.000'))
  const row = page.getByRole('row', { name: /Bu Rina/ })
  await expect(row).toContainText('Belum lunas')
  await row.getByRole('link', { name: 'Bu Rina' }).click()
  await expect(page.getByRole('heading', { name: 'Kasbon Bu Rina' })).toBeVisible()

  await page.getByRole('button', { name: 'Terima pembayaran' }).first().click()
  let dialog = page.getByRole('dialog', { name: 'Terima pembayaran' })
  await dialog.getByRole('textbox', { name: 'Jumlah (Rp)' }).fill('10000')
  await dialog.getByRole('button', { name: 'Simpan' }).click()
  await expectToast(page, 'Pembayaran Rp10.000 tercatat')
  await expect(page.getByRole('main')).toContainText(loose('Sisa kasbon Rp26.000'))

  await page.getByRole('button', { name: 'Terima pembayaran' }).first().click()
  dialog = page.getByRole('dialog', { name: 'Terima pembayaran' })
  await dialog.getByRole('button', { name: 'Lunasi' }).click()
  await dialog.getByRole('button', { name: 'Simpan' }).click()
  await expect(page.getByRole('main')).toContainText(loose('Status Lunas'))

  // The two instalments are cash into the open drawer.
  const shift = (await store.api('GET', '/shifts')).data[0]
  expect(shift.receivablePayments).toBe(36000)
  expect((await store.api('GET', `/stock/products/${p.id}`)).onHand).toBe(17)
})

test('kasbon report lists the open balance per customer', async ({ ownerPage: page, store }) => {
  const p = await store.product({ sellingPrice: 12000 })
  const k = await store.api('POST', '/payment-methods', { name: 'Kasbon', kind: 'credit' })
  const m = await store.api('POST', '/members', { name: 'Pak Budi', phone: '081298765432' })
  await store.openShift()
  await store.api('POST', '/sales', { lines: [{ productId: p.id, qty: 2 }], paymentMethodId: k.id, memberId: m.id, paid: 0 })
  await page.goto('/laporan/kasbon')
  await expect(page.getByRole('row', { name: /Pak Budi/ })).toContainText('Rp24.000')
  await page.getByRole('row', { name: /Pak Budi/ }).getByRole('link').first().click()
  await expect(page.getByRole('main')).toContainText('Pak Budi')
  await expect(page.getByRole('main')).toContainText('Rp24.000')
})
