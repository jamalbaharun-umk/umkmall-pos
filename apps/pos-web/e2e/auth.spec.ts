import { test, expect } from '@playwright/test'
import { newOwner, signInContext } from './support/fixtures'

test('signed out: the sign-in page, and a screen sends you back to it', async ({ page }) => {
  await page.goto('/kasir/riwayat')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'Masuk ke Tokolio' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Nomor WhatsApp' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Kirim kode' })).toBeDisabled()
  await expect(page.getByRole('link', { name: 'Masuk sebagai kasir (PIN)' })).toBeVisible()
})

test('dev sign-in button signs the owner in; the token never reaches page script', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Masuk (pengembangan)' }).click()
  await expect(page.getByRole('heading', { name: 'Dasbor', level: 1 })).toBeVisible()
  const cookie = (await page.context().cookies()).find((c) => c.name === 'pos_session')
  expect(cookie?.httpOnly).toBe(true)
  expect(await page.evaluate(() => document.cookie)).not.toContain('pos_session')
})

test('sign out from the account menu ends the session', async ({ page, context }) => {
  await signInContext(context, (await newOwner()).token)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Dasbor', level: 1 })).toBeVisible()
  await page.getByRole('banner').getByRole('button', { name: /Pemilik/ }).click()
  await page.getByRole('menuitem', { name: /Keluar/ }).click()
  await expect(page.getByRole('heading', { name: 'Masuk ke Tokolio' })).toBeVisible()
  await page.goto('/kasir/riwayat')
  await expect(page.getByRole('heading', { name: 'Masuk ke Tokolio' })).toBeVisible()
})
