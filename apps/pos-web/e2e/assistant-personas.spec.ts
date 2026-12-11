import { test, expect } from './support/fixtures'
import { expectToast } from './support/ui'

// Preset assistants and their connections (A6, design 82 v8). The e2e stack runs pos-api with AI_PROVIDER off and
// without Composio: the switches, the picker and the Koneksi page work; every outside service says "Belum tersedia".

test('the owner turns Asisten Stok on and the chat offers Otomatis, Kasir and Stok @phone', async ({ ownerPage: page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/pengaturan/asisten-pos')
  await expect(page.getByRole('heading', { name: 'Asisten siap pakai' })).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Asisten Kasir menyala' })).toBeChecked()
  await expect(page.getByText(/Kredit dipotong sesuai pemakaian/)).toBeVisible()
  await page.getByRole('switch', { name: 'Asisten Stok mati' }).click()
  await expectToast(page, 'Asisten Stok dinyalakan')
  await expect(page.getByRole('switch', { name: 'Asisten Stok menyala' })).toBeChecked()

  await page.goto('/asisten')
  const picker = page.getByRole('radiogroup', { name: 'Tanya ke' })
  await expect(picker.getByRole('radio')).toHaveText(['✓ Otomatis', 'Kasir', 'Stok'])
  await picker.getByRole('radio', { name: 'Stok' }).click()
  await expect(picker.getByRole('radio', { name: /Stok/ })).toHaveAttribute('aria-checked', 'true')
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  expect(sideways).toBe(false)
  expect(errors).toEqual([])
})

test('Koneksi asisten lists every service in words, and Log asisten starts empty @phone', async ({ ownerPage: page }) => {
  await page.goto('/pengaturan/koneksi')
  await expect(page.getByRole('heading', { name: 'Koneksi asisten', level: 1 })).toBeVisible()
  const row = (name: string) => page.getByRole('listitem').filter({ has: page.getByText(name, { exact: true }) })
  await expect(row('WhatsApp')).toContainText('Siap, lewat tautan')
  await expect(row('Gmail')).toContainText('Belum tersedia')
  await expect(row('Gmail').getByRole('button')).toHaveCount(0)
  await page.getByRole('main').getByRole('link', { name: 'Log asisten' }).click()
  await expect(page.getByText('Belum ada tindakan asisten')).toBeVisible()
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  expect(sideways).toBe(false)
})
