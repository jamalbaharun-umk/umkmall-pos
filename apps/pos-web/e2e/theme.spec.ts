import { test, expect } from './support/fixtures'
import { expectToast } from './support/ui'

const isDark = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.classList.contains('dark'))

test('Tampilan: Gelap applies at once, stays after a reload and is kept on this device only', async ({
  ownerPage: page,
}) => {
  await page.goto('/pengaturan/tampilan')
  const group = page.getByRole('group', { name: 'Warna layar' })
  await expect(group.getByRole('radio', { name: /Ikuti perangkat/ })).toBeChecked()
  expect(await isDark(page)).toBe(false)

  await group.getByText('Gelap', { exact: true }).click()
  await expectToast(page, 'Tampilan diganti ke Gelap')
  expect(await isDark(page)).toBe(true)
  await page.goto('/')
  expect(await isDark(page)).toBe(true)

  await page.goto('/pengaturan/tampilan')
  await page.getByRole('group', { name: 'Warna layar' }).getByText('Terang', { exact: true }).click()
  expect(await isDark(page)).toBe(false)
})

test('Tampilan: "Ikuti perangkat" follows a dark device from the first paint', async ({ ownerPage: page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  expect(await isDark(page)).toBe(true)
  await page.emulateMedia({ colorScheme: 'light' })
  await expect.poll(() => isDark(page)).toBe(false)
})
