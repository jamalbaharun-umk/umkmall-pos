import { test, expect } from './support/fixtures'
import { choose, expectToast } from './support/ui'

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
  // The till reads Mode restoran after it opens; the order types show once it has.
  await expect(page.getByRole('radiogroup', { name: 'Jenis pesanan' })).toBeVisible()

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
  // The till reads Mode restoran after it opens; the order types show once it has.
  await expect(page.getByRole('radiogroup', { name: 'Jenis pesanan' })).toBeVisible()

  await page.getByRole('button', { name: 'Tambah Es Kopi Susu' }).first().click()
  const sheet = page.getByRole('dialog', { name: 'Es Kopi Susu' })
  await expect(sheet.getByText('Habis: Susu oat')).toBeVisible()
  await expect(sheet.getByRole('checkbox', { name: /Extra shot/ })).toHaveCount(1)
  await expect(sheet.getByRole('checkbox', { name: /Susu oat/ })).toHaveCount(0)
  await expect(sheet.getByRole('radio', { name: /Susu oat/ })).toHaveCount(0)
})

// Design 76: the order type above the menu, the table at the cart, and an ojol order paid through its app.
test('the cashier rings up a takeaway with a table name, then a GoFood order at the ojol price @phone', async ({
  ownerPage: page,
  store,
}) => {
  await store.product({ name: 'Mie Ayam', sellingPrice: 15000, ojolPrice: 18000, type: 'non_stock', stock: 0 })
  await store.api('PUT', '/restaurant/settings', { enabled: true, defaultOrderType: 'dine_in' })
  await store.openShift()
  await page.goto('/kasir')
  // The till reads Mode restoran after it opens; the order types show once it has.
  await expect(page.getByRole('radiogroup', { name: 'Jenis pesanan' })).toBeVisible()

  const types = page.getByRole('radiogroup', { name: 'Jenis pesanan' })
  await expect(types.getByRole('radio', { name: 'Makan di sini' })).toBeChecked()
  await types.getByRole('radio', { name: 'Bungkus' }).click()
  await page.getByRole('button', { name: 'Tambah Mie Ayam' }).first().click()
  await page.getByRole('textbox', { name: 'Nomor meja atau nama (boleh kosong)' }).fill('Bu Rina')
  await page.getByRole('button', { name: 'Lanjut ke pembayaran' }).click()
  const pay = page.getByRole('dialog', { name: 'Pembayaran' })
  await pay.getByRole('button', { name: 'Uang pas', exact: true }).click()
  await pay.getByRole('button', { name: /^Bayar/ }).click()
  await expect(page.getByRole('dialog', { name: 'Pembayaran berhasil' })).toBeVisible()
  let sale = (await store.api('GET', '/sales')).data[0]
  let detail = await store.api('GET', `/sales/${sale.id}`)
  expect(detail).toMatchObject({ orderType: 'takeaway', tableLabel: 'Bu Rina', queueLabel: 'A-001', total: 15000 })
  await page.getByRole('dialog', { name: 'Pembayaran berhasil' }).getByRole('button', { name: 'Transaksi baru' }).click()

  // The next order starts at the starting type again; Ojol asks for the app and prices with the ojol price.
  await expect(types.getByRole('radio', { name: 'Makan di sini' })).toBeChecked()
  await types.getByRole('radio', { name: 'Ojol' }).click()
  const apps = page.getByRole('dialog', { name: 'Pesanan dari mana?' })
  await apps.getByText('GoFood', { exact: true }).click()
  await apps.getByRole('button', { name: 'Pilih' }).click()
  await page.getByRole('button', { name: 'Tambah Mie Ayam' }).first().click()
  await expect(page.getByText('Ojol, GoFood').first()).toBeVisible()
  await expect(page.getByText('Rp18.000').first()).toBeVisible()
  await page.getByRole('button', { name: 'Lanjut ke pembayaran' }).click()
  const ojol = page.getByRole('dialog', { name: 'Pembayaran' })
  await expect(ojol.getByText('Dibayar lewat GoFood')).toBeVisible()
  await expect(ojol.getByRole('radio', { name: 'Tunai' })).toHaveCount(0)
  // Without signal an ojol order does not wait on the device: it stays in the cart, said in words.
  await page.context().setOffline(true)
  await ojol.getByRole('button', { name: 'Simpan pesanan' }).click()
  await expect(ojol.getByText(/Pesanan ojol perlu sinyal untuk disimpan/)).toBeVisible()
  await page.context().setOffline(false)
  await ojol.getByRole('button', { name: 'Simpan pesanan' }).click()
  await expect(page.getByRole('dialog', { name: 'Pembayaran berhasil' })).toBeVisible()

  sale = (await store.api('GET', '/sales')).data[0]
  detail = await store.api('GET', `/sales/${sale.id}`)
  expect(detail).toMatchObject({ orderType: 'ojol', ojolApp: 'gofood', queueLabel: 'A-002', total: 18000, change: 0 })

  // The receipt prints the queue big, then the order type; the first one also names the table.
  await page.goto(`/kasir/struk/${sale.id}`)
  await expect(page.getByText('A-002', { exact: true })).toBeVisible()
  await expect(page.getByText('OJOL, GOFOOD', { exact: true })).toBeVisible()
  const first = (await store.api('GET', '/sales')).data[1]
  await page.goto(`/kasir/struk/${first.id}`)
  await expect(page.getByText('BUNGKUS', { exact: true })).toBeVisible()
  await expect(page.getByText('Meja/nama: Bu Rina')).toBeVisible()

  // The report splits revenue by order type and ojol app; the shift names what the app collected, outside the drawer.
  await page.goto('/laporan/jenis-pesanan')
  await expect(page.getByRole('heading', { name: 'Omzet per jenis pesanan' })).toBeVisible()
  await expect(page.getByText('Ojol, GoFood', { exact: true })).toBeVisible()
  await expect(page.getByText('Bungkus', { exact: true })).toBeVisible()
  const { shift } = await store.api('GET', '/shifts/current')
  expect(shift.platformSales).toBe(18000)
})

// Design 77 screens 3 to 6: stations route categories; after payment the till prints one ticket per station, no prices.
test('the owner sets up Dapur and Bar, and a sale prints one ticket for each @phone', async ({ ownerPage: page, store }) => {
  const makanan = await store.api('POST', '/catalog/categories', { name: 'Makanan' })
  await store.product({ name: 'Mie Ayam', sellingPrice: 15000, categoryId: makanan.id, type: 'non_stock', stock: 0 })
  await store.product({ name: 'Es Jeruk', sellingPrice: 7000, type: 'non_stock', stock: 0 })
  await store.api('PUT', '/restaurant/settings', { enabled: true, orderTypes: false })
  await page.addInitScript(() => {
    ;(window as unknown as { printed: number }).printed = 0
    window.print = () => {
      ;(window as unknown as { printed: number }).printed += 1
    }
  })

  await page.goto('/pengaturan/tiket-dapur')
  await expect(page.getByText('Belum ada station')).toBeVisible()
  await page.getByRole('button', { name: 'Tambah station' }).click()
  let editor = page.getByRole('dialog', { name: 'Station baru' })
  await editor.getByRole('button', { name: 'Simpan station' }).click()
  await expect(editor.getByText('Nama station wajib diisi')).toBeVisible()
  await editor.getByRole('textbox', { name: 'Nama station' }).fill('Dapur')
  await editor.getByText('Makanan', { exact: true }).click()
  await editor.getByRole('button', { name: 'Simpan station' }).click()
  await expectToast(page, 'Station ditambahkan')
  await expect(page.getByText('Kategori Minuman belum masuk station, jadi tidak tercetak di tiket mana pun.')).toBeVisible()
  await page.getByRole('button', { name: 'Tambah station' }).click()
  editor = page.getByRole('dialog', { name: 'Station baru' })
  await expect(editor.getByText('Makanan (di Dapur)')).toBeVisible()
  await editor.getByRole('textbox', { name: 'Nama station' }).fill('Bar')
  await editor.getByText('Minuman', { exact: true }).click()
  await editor.getByRole('button', { name: 'Simpan station' }).click()
  await expectToast(page, 'Station ditambahkan')
  await expect(page.getByText(/belum masuk station/)).toHaveCount(0)

  await store.openShift()
  await page.goto('/kasir')
  await page.getByRole('button', { name: 'Tambah Mie Ayam' }).first().click()
  await page.getByRole('button', { name: 'Tambah Es Jeruk' }).first().click()
  await page.getByRole('button', { name: 'Lanjut ke pembayaran' }).click()
  const pay = page.getByRole('dialog', { name: 'Pembayaran' })
  await pay.getByRole('button', { name: 'Uang pas', exact: true }).click()
  await pay.getByRole('button', { name: /^Bayar/ }).click()
  await page.getByRole('dialog', { name: 'Pembayaran berhasil' }).getByRole('button', { name: 'Cetak tiket dapur' }).click()

  const dapur = page.getByRole('article', { name: 'Tiket Dapur' })
  const bar = page.getByRole('article', { name: 'Tiket Bar' })
  await expect(dapur.getByText('1x Mie Ayam')).toBeVisible()
  await expect(bar.getByText('1x Es Jeruk')).toBeVisible()
  await expect(dapur.getByText(/Rp/)).toHaveCount(0)
  const status = page.getByRole('list', { name: 'Status tiket' })
  await expect(status.getByText('Tercetak')).toHaveCount(2)
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1)
  const sale = (await store.api('GET', '/sales')).data[0]
  const { tickets } = await store.api('GET', `/sales/${sale.id}/kitchen-tickets`)
  expect(tickets.map((t: { printedAt: string | null }) => t.printedAt !== null)).toEqual([true, true])
  await expect(page.getByRole('button', { name: 'Cetak ulang tiket' })).toBeVisible()
})

// Design 77b: the owner builds a paket from fixed items and one slot; the till asks the slot and lists the items.
test('the owner builds a paket with fixed items and a drink slot, and the till sells it @phone', async ({
  ownerPage: page,
  store,
}) => {
  for (const [name, price] of [
    ['Nasi Putih', 5000],
    ['Ayam Goreng', 15000],
    ['Es Teh', 4000],
    ['Es Jeruk', 6000],
  ] as const)
    await store.product({ name, sellingPrice: price, type: 'non_stock', stock: 0 })
  await store.api('PUT', '/restaurant/settings', { enabled: true, orderTypes: false })

  await page.goto('/catalog/products/baru')
  await choose(page, page.getByRole('combobox', { name: 'Jenis' }), 'Paket')
  await expect(page.getByText('Modal paket dihitung dari isinya setiap kali terjual.')).toBeVisible()
  await page.getByRole('textbox', { name: 'Nama' }).fill('Paket Hemat A')
  await page.getByRole('textbox', { name: 'Harga jual' }).fill('28000')
  await page.getByRole('button', { name: 'Simpan', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Paket Hemat A/, level: 1 })).toBeVisible()

  for (const name of ['Nasi Putih', 'Ayam Goreng']) {
    await page.getByRole('button', { name: 'Tambah isi' }).click()
    await choose(page, page.getByRole('combobox', { name: 'Tambah isi' }), new RegExp(name))
  }
  await page.getByRole('button', { name: 'Simpan isi' }).click()
  await expectToast(page, 'Paket disimpan')

  await page.getByRole('button', { name: 'Tambah slot' }).click()
  const slot = page.getByRole('dialog', { name: 'Slot baru' })
  await slot.getByRole('textbox', { name: 'Nama slot' }).fill('Pilih minuman')
  await choose(page, slot.getByRole('combobox', { name: 'Tambah pilihan' }), /Es Teh/)
  await slot.getByRole('button', { name: 'Simpan slot' }).click()
  await expect(slot.getByText('Isi minimal dua pilihan di tiap slot.')).toBeVisible()
  await choose(page, slot.getByRole('combobox', { name: 'Tambah pilihan' }), /Es Jeruk/)
  await slot.getByRole('textbox', { name: 'Harga tambahan Es Jeruk' }).fill('2000')
  await slot.getByRole('button', { name: 'Simpan slot' }).click()
  await expectToast(page, 'Paket disimpan')
  await expect(page.getByText('Pilih minuman')).toBeVisible()

  await store.openShift()
  await page.goto('/kasir')
  await page.getByRole('button', { name: 'Tambah Paket Hemat A' }).first().click()
  const sheet = page.getByRole('dialog', { name: 'Paket Hemat A' })
  await expect(sheet.getByText('Nasi Putih, Ayam Goreng')).toBeVisible()
  await sheet.getByText('Es Jeruk', { exact: true }).click()
  await sheet.getByRole('button', { name: 'Tambah ke keranjang Rp30.000' }).click()
  await expect(sheet).toBeHidden()
  await page.getByRole('button', { name: 'Lanjut ke pembayaran' }).click()
  const pay = page.getByRole('dialog', { name: 'Pembayaran' })
  await pay.getByRole('button', { name: 'Uang pas', exact: true }).click()
  await pay.getByRole('button', { name: /^Bayar/ }).click()
  await expect(page.getByRole('dialog', { name: 'Pembayaran berhasil' })).toBeVisible()

  const sale = (await store.api('GET', '/sales')).data[0]
  expect(sale.total).toBe(30000)
  const detail = await store.api('GET', `/sales/${sale.id}`)
  expect(JSON.stringify(detail.lines[0])).toContain('Es Jeruk')
})

// Design 78: the Android app's bridge, faked in the page. Printers outlive a page load (the app keeps them on the
// device); every print is answered as printed.
function fakeApp() {
  type Job = { printerId: string; lines: { t: string }[]; drawer?: boolean }
  const w = window as unknown as { printers: unknown[]; jobs: Job[]; TokolioPrinter: unknown }
  const keep = () => localStorage.setItem('fake-printers', JSON.stringify(w.printers))
  w.printers = JSON.parse(localStorage.getItem('fake-printers') ?? '[]')
  w.jobs = []
  w.TokolioPrinter = {
    info: () => JSON.stringify({ version: '1.0.0', printers: w.printers }),
    discover: (kind: string) => JSON.stringify({ found: kind === 'sunmi' ? [{ kind: 'sunmi', address: 'builtin', name: 'Sunmi' }] : [] }),
    save: (json: string) => {
      const p = { ...JSON.parse(json), connected: null }
      p.id = p.id || `p${w.printers.length + 1}`
      w.printers = [...w.printers.filter((x) => (x as { id: string }).id !== p.id), p]
      keep()
      return JSON.stringify(p)
    },
    remove: (id: string) => {
      w.printers = w.printers.filter((x) => (x as { id: string }).id !== id)
      keep()
    },
    print: (json: string) => {
      const id = `job${w.jobs.length + 1}`
      w.jobs.push(JSON.parse(json))
      setTimeout(() => window.dispatchEvent(new CustomEvent('tokolio-print', { detail: { jobId: id, ok: true } })), 10)
      return id
    },
  }
}

test('in the Android app the owner adds the Sunmi printer, and a cash sale prints by itself and opens the drawer @phone', async ({
  ownerPage: page,
  store,
}) => {
  await store.product({ name: 'Mie Ayam', sellingPrice: 15000, type: 'non_stock', stock: 0 })
  await page.addInitScript(fakeApp)
  await page.goto('/pengaturan/printer')
  await expect(page.getByText('Belum ada printer')).toBeVisible()
  await page.getByRole('button', { name: 'Tambah printer' }).click()
  const editor = page.getByRole('dialog', { name: 'Printer baru' })
  await editor.getByText('Printer bawaan Sunmi', { exact: true }).click()
  await expect(editor.getByRole('textbox', { name: 'Nama printer' })).toHaveValue('Printer Kasir')
  await editor.getByRole('switch', { name: /Buka laci kas/ }).click()
  await editor.getByRole('button', { name: 'Simpan' }).click()
  await expectToast(page, 'Cetak uji berhasil. Laci kas juga terbuka.')
  await expect(page.getByRole('list', { name: 'Daftar printer' })).toContainText('Struk, laci kas')
  await expect.poll(async () => (await store.api('GET', '/restaurant/setup')).steps.find((s: { key: string }) => s.key === 'printer')?.done).toBe(true)

  await store.openShift()
  await page.goto('/kasir')
  await page.getByRole('button', { name: 'Tambah Mie Ayam' }).first().click()
  await page.getByRole('button', { name: 'Lanjut ke pembayaran' }).click()
  const pay = page.getByRole('dialog', { name: 'Pembayaran' })
  await pay.getByRole('button', { name: 'Uang pas', exact: true }).click()
  await pay.getByRole('button', { name: /^Bayar/ }).click()
  await expect(page.getByRole('dialog', { name: 'Pembayaran berhasil' }).getByText('Struk tercetak')).toBeVisible()
  const jobs = await page.evaluate(() => (window as unknown as { jobs: { drawer?: boolean; lines: { t: string }[] }[] }).jobs)
  const receipt = jobs.at(-1)!
  expect(receipt.drawer).toBe(true)
  expect(receipt.lines.map((l) => l.t)).toContain('Total                   Rp15.000')
})
