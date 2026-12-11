import { randomUUID } from 'node:crypto'
import { apiAs } from './support/api'
import { test, expect } from './support/fixtures'
import { POS_API } from './support/env'
import { expectToast, loose } from './support/ui'

test('a new store starts from a template, fills a price and goes to the till @phone', async ({ ownerPage: page, store }) => {
  await page.goto('/mulai')
  // UMK-2385 design 74: a store without a business type is asked first; a shop is not offered Restaurant mode.
  await expect(page.getByRole('heading', { name: 'Usaha Anda apa?' })).toBeVisible()
  await page.getByText('Toko atau warung kelontong').click()
  await page.getByRole('button', { name: 'Lanjut' }).click()
  await expectToast(page, 'Jenis usaha disimpan')
  await expect(page.getByRole('heading', { name: 'Mulai dari mana?' })).toBeVisible()
  await page.getByText('Mulai dari template').click()
  await expect(page).toHaveURL(/\/mulai\/template$/)
  await expect(page.getByRole('heading', { name: 'Pilih jenis usaha' })).toBeVisible()
  await page.getByRole('radio').first().click({ force: true })
  await page.getByRole('button', { name: /^Pakai template / }).click()
  await expectToast(page, /Toko siap: \d+ produk ditambahkan/)
  await expect(page).toHaveURL(/\/mulai\/harga$/)

  const products = (await store.api('GET', '/catalog/products?perPage=100')).data as { id: string; name: string; sellingPrice: number }[]
  expect(products.length).toBeGreaterThan(0)
  const first = products[0]
  await page.getByRole('textbox', { name: new RegExp(`^${first.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(per `) }).fill('12000')
  await page.getByRole('button', { name: 'Mulai jualan' }).click()
  // "Mulai jualan" reloads the page into the till, so its toast does not survive; the saved price is checked instead.
  await expect(page).toHaveURL(/\/kasir/)
  await expect(page.getByRole('heading', { name: 'Buka kasir hari ini' })).toBeVisible()
  expect((await store.api('GET', `/catalog/products/${first.id}`)).sellingPrice).toBe(12000)
})

test('a product with sizes is sold from the variant picker and only that size loses stock @phone', async ({ ownerPage: page, store }) => {
  const seed = await store.product({ name: 'Topi', sellingPrice: 30000 })
  const categoryId = (await store.api('GET', `/catalog/products/${seed.id}`)).categoryId
  await store.api('POST', '/catalog/variant-groups', {
    id: randomUUID(),
    categoryId,
    name: 'Kaos Polos',
    sizes: ['M', 'L'],
    colors: [],
    variants: [
      { size: 'M', sellingPrice: 50000, stock: 3 },
      { size: 'L', sellingPrice: 55000, stock: 2 },
    ],
  })
  await store.openShift()
  await page.goto('/kasir')
  await page.getByRole('button', { name: 'Pilih varian Kaos Polos' }).first().click()
  const picker = page.getByRole('dialog', { name: 'Kaos Polos' })
  await picker.getByRole('group', { name: 'Ukuran' }).getByText('L', { exact: true }).click()
  await expect(picker).toContainText(loose('Rp55.000 · Stok 2'))
  await picker.getByRole('button', { name: 'Masukkan ke keranjang' }).click()
  await expect(picker).toBeHidden()

  await page.getByRole('button', { name: 'Lanjut ke pembayaran' }).click()
  const pay = page.getByRole('dialog', { name: 'Pembayaran' })
  await pay.getByRole('button', { name: 'Uang pas', exact: true }).click()
  await pay.getByRole('button', { name: /^Bayar/ }).click()
  await expect.poll(async () => (await store.api('GET', '/sales')).data.length).toBe(1)

  const variants = (await store.api('GET', '/catalog/products?perPage=100&search=Kaos')).data as { id: string; name: string }[]
  const stockOf = async (size: string) => {
    const v = variants.find((p) => p.name.endsWith(size))
    return (await store.api('GET', `/stock/products/${v!.id}`)).onHand
  }
  expect(await stockOf('L')).toBe(1)
  expect(await stockOf('M')).toBe(3)
})

test('a collector\'s kasbon cash is held outside the drawer until the owner receives the deposit in Kas toko', async ({ ownerPage: page, store }) => {
  const p = await store.product({ name: 'Beras 5 kg', sellingPrice: 70000 })
  const credit = await store.api('POST', '/payment-methods', { name: 'Kasbon', kind: 'credit' })
  const member = await store.api('POST', '/members', { name: 'Pak Budi', phone: '081298765432' })
  await store.openShift()
  await store.api('POST', '/sales', { lines: [{ productId: p.id, qty: 1 }], paymentMethodId: credit.id, memberId: member.id, paid: 0 })
  const receivable = (await store.api('GET', '/receivables')).data[0]

  // A collector-only staff member on a bound device takes Rp30.000 without a shift.
  const role = await store.api('POST', '/roles', { name: 'Penagih', permissions: ['receivables.manage'] })
  const collector = await store.api('POST', '/staff', { name: 'Dodi', pin: '357911', roleIds: [role.id] })
  const { deviceToken } = await store.api('POST', '/staff/devices', { name: 'HP penagih' })
  const signIn = await fetch(`${POS_API}/auth/pin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-pos-device': deviceToken },
    body: JSON.stringify({ staffId: collector.id, pin: '357911' }),
  })
  expect(signIn.status).toBe(200)
  const asCollector = apiAs((await signIn.json()).sessionToken, { 'x-pos-device': deviceToken })
  await asCollector('POST', `/receivables/${receivable.id}/payments`, { amount: 30000 }, { 'idempotency-key': randomUUID() })

  await page.goto('/kas-toko')
  await expect(page.getByRole('heading', { name: 'Kas toko', level: 1 })).toBeVisible()
  const held = page.getByText('Dipegang penagih', { exact: true }).locator('..')
  await expect(held).toContainText('Rp30.000')
  await page.getByRole('button', { name: 'Terima setoran' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Terima setoran' })
  await dialog.getByRole('textbox', { name: 'Jumlah uang diterima' }).fill('30000')
  await dialog.getByRole('button', { name: 'Terima setoran' }).click()
  await expectToast(page, 'Setoran Rp30.000 dari Dodi diterima. Masih dipegang Rp0')
  await expect(held).toContainText('Rp0')

  await page.getByRole('link', { name: 'Riwayat setoran' }).click()
  await expect(page.getByRole('heading', { name: 'Riwayat setoran penagih' })).toBeVisible()
  await expect(page.getByText('Dodi').filter({ visible: true }).first()).toBeVisible()
})

test('a cafe is offered Restaurant mode at Mulai and turns it on @phone', async ({ ownerPage: page, store }) => {
  await page.goto('/mulai')
  await expect(page.getByRole('heading', { name: 'Usaha Anda apa?' })).toBeVisible()
  await page.getByText('Kafe atau kedai kopi').click()
  await page.getByRole('button', { name: 'Lanjut' }).click()
  await expect(page.getByRole('heading', { name: 'Mode restoran kami nyalakan' })).toBeVisible()
  // The menu has a "Tiket dapur" entry too (kitchen stations, PR 311): read the list on the page.
  await expect(page.getByRole('main').getByText('Tiket dapur')).toBeVisible()
  await page.getByRole('button', { name: 'Lanjut' }).click()
  await expectToast(page, 'Mode restoran menyala')
  await expect(page.getByRole('heading', { name: 'Mulai dari mana?' })).toBeVisible()
  expect((await store.api('GET', '/restaurant/settings')).enabled).toBe(true)
  expect((await store.api('GET', '/store/profile')).businessType).toBe('cafe')
})
