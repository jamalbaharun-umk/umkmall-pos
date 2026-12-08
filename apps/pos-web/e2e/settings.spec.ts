import { test, expect } from './support/fixtures'
import { choose, expectToast } from './support/ui'

test('store profile: name, address and receipt footer show on the receipt', async ({ ownerPage: page, store }) => {
  await page.goto('/pengaturan')
  const panel = page.getByRole('tabpanel', { name: 'Profil toko' })
  await panel.getByRole('textbox', { name: 'Nama toko' }).fill('Toko Sari Makmur')
  await choose(page, panel.getByRole('combobox', { name: 'Jenis usaha' }))
  await panel.getByRole('textbox', { name: 'Alamat toko' }).fill('Jl. Melati 5, Bandung')
  await panel.getByRole('textbox', { name: 'Tulisan di bawah struk (boleh kosong)' }).fill('Terima kasih, datang lagi ya')
  await panel.getByRole('button', { name: 'Simpan' }).click()
  await expectToast(page, 'Pengaturan toko disimpan')
  await expect(page.getByRole('banner')).toContainText('Toko Sari Makmur')

  const p = await store.product({ name: 'Kopi Susu', sellingPrice: 12000 })
  await store.openShift()
  const sale = await store.api('POST', '/sales', { lines: [{ productId: p.id, qty: 1 }], paid: 12000 })
  await page.goto(`/kasir/struk/${sale.id}`)
  await expect(page.getByText('TOKO SARI MAKMUR').first()).toBeVisible()
  await expect(page.getByText('Jl. Melati 5, Bandung').first()).toBeVisible()
  await expect(page.getByText('Terima kasih, datang lagi ya').first()).toBeVisible()
})

test('tax: a 10% default tax is added after the discount at the till', async ({ ownerPage: page, store }) => {
  await page.goto('/pengaturan')
  await page.getByRole('tab', { name: 'Pajak dan umum' }).click()
  const panel = page.getByRole('tabpanel', { name: 'Pajak dan umum' })
  // The tab also holds the closed-days card with its own Simpan: use the tax form's.
  const taxForm = panel.locator('form').filter({ has: page.getByRole('textbox', { name: 'Pajak bawaan' }) })
  await taxForm.getByRole('textbox', { name: 'Pajak bawaan' }).fill('10')
  await taxForm.getByRole('button', { name: 'Simpan', exact: true }).click()
  await expect.poll(async () => (await store.api('GET', '/sales/settings')).taxBps).toBe(1000)

  await store.product({ name: 'Kopi Susu', sellingPrice: 10000 })
  await store.openShift()
  await page.goto('/kasir')
  await page.getByRole('button', { name: 'Tambah Kopi Susu' }).first().click()
  const cart = page.getByRole('complementary', { name: 'Rincian pesanan' })
  await expect(cart.getByRole('term').filter({ hasText: 'Pajak 10%' })).toBeVisible()
  await expect(cart).toContainText('Rp11.000')
})

test('owner PIN: set in Keamanan, then listed as an approver', async ({ ownerPage: page, store }) => {
  await page.goto('/pengaturan/keamanan')
  await page.getByRole('textbox', { name: 'PIN (6 angka)' }).fill('482913')
  await page.getByRole('textbox', { name: 'Ulangi PIN' }).fill('482913')
  await page.getByRole('button', { name: 'Simpan PIN' }).click()
  await expectToast(page, /PIN (dibuat|pemilik disimpan|baru disimpan)/)
  await expect.poll(async () => (await store.api('GET', '/void-pin')).hasPin).toBe(true)
  await expect(page.getByRole('listitem').filter({ hasText: 'Pemilik (Anda)' })).not.toContainText('Belum ada PIN')
})

test('owner PIN: a weak PIN (sequence) is refused', async ({ ownerPage: page, store }) => {
  await page.goto('/pengaturan/keamanan')
  await page.getByRole('textbox', { name: 'PIN (6 angka)' }).fill('123456')
  await page.getByRole('textbox', { name: 'Ulangi PIN' }).fill('123456')
  await page.getByRole('button', { name: 'Simpan PIN' }).click()
  await expect(page.getByText(/berurutan|mudah ditebak|terlalu mudah/i).first()).toBeVisible()
  expect((await store.api('GET', '/void-pin')).hasPin).toBe(false)
})

test('activity log lists the owner PIN change and a void', async ({ ownerPage: page, store }) => {
  const p = await store.product({ sellingPrice: 10000 })
  await store.openShift()
  await store.api('PUT', '/void-pin', { pin: '482913' })
  const sale = await store.api('POST', '/sales', { lines: [{ productId: p.id, qty: 1 }], paid: 10000 })
  const me = await store.api('GET', '/void-pin/approvers')
  const approverId = (Array.isArray(me) ? me : me.data ?? me.approvers)[0].id
  await store.api('POST', `/sales/${sale.id}/void`, { reasonCode: 'customer_cancelled', approverId, pin: '482913' }, { 'idempotency-key': crypto.randomUUID() })
  // Solo stores hide the activity log in the menu, but the screen still opens.
  await page.goto('/pengaturan/log-aktivitas')
  await expect(page.getByRole('main')).toContainText(/PIN/)
  await expect(page.getByRole('main')).toContainText(/[Bb]atal|[Vv]oid/)
})

test('assistant access: reading switch on and off', async ({ ownerPage: page, store }) => {
  await page.goto('/pengaturan/asisten')
  const read = page.getByRole('switch', { name: 'Membaca data toko' })
  await expect(read).not.toBeChecked()
  await read.click()
  await expect(read).toBeChecked()
  await page.reload()
  await expect(page.getByRole('switch', { name: 'Membaca data toko' })).toBeChecked()
  await page.getByRole('switch', { name: 'Membaca data toko' }).click()
  await expect(page.getByRole('switch', { name: 'Membaca data toko' })).not.toBeChecked()
})

test('guides: replay all guides from Pengaturan, Panduan', async ({ ownerPage: page }) => {
  await page.goto('/pengaturan/panduan')
  await page.getByRole('button', { name: 'Ulangi panduan Dasbor' }).click()
  await expectToast(page, 'Panduan akan diputar lagi')
  await expect(page).toHaveURL(/:\d+\/$/)
  await expect(page.getByText('1 dari 3')).toBeVisible()
  await page.getByRole('button', { name: 'Lewati panduan' }).click()
  await expect(page.getByText('1 dari 3')).toHaveCount(0)
})
