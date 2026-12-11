import { test, expect, newOwner, signInContext, skipGuides, storeOf } from './support/fixtures'

test('signed out: the sign-in page, and a screen sends you back to it', async ({ page }) => {
  await page.goto('/kasir/riwayat')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'Masuk ke Tokolio' })).toBeVisible()
  // No Clerk key in this suite: the owner's Google sign-in says it is not set up; the cashier PIN still works.
  await expect(page.getByText('Masuk pemilik toko belum diatur di lingkungan ini.')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Nomor WhatsApp' })).toHaveCount(0)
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
  // The page waits for hydration (fixtures) and starts past the first-run guide, whose coach mark otherwise opens over
  // the header while the menu is clicked on a busy machine (CI, PR 307).
  const owner = await newOwner()
  await skipGuides(storeOf(owner).api)
  await signInContext(context, owner.token)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Dasbor', level: 1 })).toBeVisible()
  await page.getByRole('banner').getByRole('button', { name: /Pemilik/ }).click()
  await page.getByRole('menuitem', { name: /Keluar/ }).click()
  await expect(page.getByRole('heading', { name: 'Masuk ke Tokolio' })).toBeVisible()
  await page.goto('/kasir/riwayat')
  await expect(page.getByRole('heading', { name: 'Masuk ke Tokolio' })).toBeVisible()
})
