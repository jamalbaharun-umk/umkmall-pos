import postgres from 'postgres'
import { test, expect } from './support/fixtures'
import { PG_ADMIN_KEY, POS_DB, dbUrl } from './support/env'
import { expectToast } from './support/ui'

// Asisten otomatis (design 81). The e2e stack runs pos-api with AI_PROVIDER off, so the messages the job would make
// are written straight into the table, as pos-api's job writes them; what is tested is what each person sees.

async function seedMessages(userId: string) {
  const sql = postgres(dbUrl('pos', PG_ADMIN_KEY, POS_DB), { max: 1, onnotice: () => {} })
  try {
    const [t] = await sql<{ id: string }[]>`select id from pos.tenants where user_id = ${userId}`
    const today = sql`(now() at time zone 'Asia/Jakarta')::date`
    const week = Array.from({ length: 7 }, (_, i) => ({ day: `2026-12-0${i + 3}`, sales: 900_000 + i * 50_000 }))
    await sql`insert into pos.assistant_auto_messages (tenant_id, kind, day, status, body, facts, credits)
      values (${t.id}, 'summary', ${today}, 'ready',
              'Kemarin hasil jualan Rp1.200.000, naik 12% dibanding hari biasa. Gula aren tinggal 2 kg.',
              ${sql.json({ week })}, 1)`
    await sql`insert into pos.assistant_auto_messages (tenant_id, kind, day, status, body, facts, credits)
      values (${t.id}, 'alerts', ${today}, 'ready', 'Stok gula aren menipis dan 3 kasbon jatuh tempo hari ini.',
              ${sql.json({
                alerts: [
                  { kind: 'stock_low', total: 1, rows: [{ name: 'Gula aren', onHand: 2, unit: 'kg', out: false }] },
                  { kind: 'kasbon_due', count: 3, amount: 450_000 },
                ],
              })}, 1)`
  } finally {
    await sql.end()
  }
}

test('the owner is asked once, and "Nanti saja" puts the question away @phone', async ({ ownerPage: page, store }) => {
  await store.product()
  await page.goto('/')
  const ask = page.getByRole('heading', { name: 'Nyalakan ringkasan pagi?' })
  await expect(ask).toBeVisible()
  await page.getByRole('button', { name: 'Nanti saja' }).click()
  await expect(ask).toBeHidden()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Dasbor' })).toBeVisible()
  await expect(ask).toBeHidden()
})

test('home cards, the inbox count, the inbox with the week chart @phone', async ({ ownerPage: page, store }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await store.product()
  await store.api('PUT', '/assistant/auto', {
    enabled: true,
    summary: true,
    alerts: true,
    promo: false,
    hour: 7,
    alertKinds: ['stock_low', 'kasbon_due'],
    monthlyCap: 40,
  })
  await seedMessages(store.userId)
  await page.goto('/')
  const cards = page.getByRole('region', { name: 'Asisten otomatis' })
  await expect(cards.getByText('Kemarin hasil jualan Rp1.200.000')).toBeVisible()
  await expect(cards.getByText('2 hal')).toBeVisible()
  await expect(cards.getByRole('link', { name: 'Lihat stok menipis' })).toBeVisible()
  await expect(cards.getByText('Memakai 1 kredit').first()).toBeVisible()
  const inbox = page.getByRole('link', { name: 'Kotak masuk asisten, 2 pesan baru' })
  await expect(inbox).toBeVisible()
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  expect(sideways).toBe(false)

  await inbox.click()
  await expect(page.getByRole('heading', { name: 'Kotak masuk asisten', level: 1 })).toBeVisible()
  await expect(page.getByText('Hasil jualan 7 hari')).toBeVisible()
  await expect(page.getByText('Kemarin', { exact: true })).toBeVisible()
  await expect(page.getByText('3 kasbon jatuh tempo, jumlah Rp450.000.')).toBeVisible()
  await expect(page.getByText(/tidak pernah nama, nomor atau catatan pelanggan/).first()).toBeVisible()

  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Kotak masuk asisten', exact: true })).toBeVisible()
  expect(errors).toEqual([])
})

test('the owner sets Asisten otomatis and sees the estimate against the cap', async ({ ownerPage: page }) => {
  await page.goto('/pengaturan/asisten-otomatis')
  await expect(page.getByRole('heading', { name: 'Asisten otomatis', level: 1 })).toBeVisible()
  await expect(page.getByText('Asisten otomatis mati. Tidak ada kredit terpakai.')).toBeVisible()
  await page.getByRole('switch', { name: 'Asisten otomatis' }).click()
  await page.getByRole('switch', { name: 'Ringkasan pagi' }).click()
  await page.getByRole('switch', { name: 'Peringatan usaha' }).click()
  await page.getByRole('switch', { name: 'Ide promo' }).click()
  await expect(page.getByText(/Perkiraan paling banyak 70 kredit per bulan\. Batas 40/)).toBeVisible()
  await page.getByLabel('Batas kredit otomatis per bulan').fill('80')
  await expect(page.getByText(/Masih di bawah batas 80/)).toBeVisible()
  await page.getByRole('button', { name: 'Simpan' }).click()
  await expectToast(page, 'Pengaturan otomatis disimpan')
  await page.reload()
  await expect(page.getByLabel('Batas kredit otomatis per bulan')).toHaveValue('80')
  await expect(page.getByRole('switch', { name: 'Ide promo' })).toBeChecked()
})
