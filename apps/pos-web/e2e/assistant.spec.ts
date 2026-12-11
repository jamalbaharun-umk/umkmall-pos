import { test, expect } from './support/fixtures'

// The e2e stack runs pos-api with AI_PROVIDER off: the screen says so and nothing can be sent.
test('Asisten POS says it is off and keeps the composer closed @phone', async ({ ownerPage: page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/asisten')
  await expect(page.getByRole('heading', { name: 'Asisten POS' })).toBeVisible()
  await expect(page.getByText('Asisten belum aktif di POS ini. Hubungi UMKMall untuk menyalakannya.')).toBeVisible()
  await expect(page.getByPlaceholder('Asisten belum aktif')).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Kirim' })).toBeDisabled()
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  expect(sideways).toBe(false)
  expect(errors).toEqual([])
})
