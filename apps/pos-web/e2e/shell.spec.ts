import { test, expect } from './support/fixtures'

test('the menu marks one current entry: Riwayat penjualan, not Kasir too', async ({ ownerPage: page }) => {
  await page.setViewportSize({ width: 1280, height: 860 })
  await page.goto('/kasir/riwayat')
  // The phone drawer holds a second, hidden copy of the menu: count the one on screen.
  const current = page.locator('[data-sidebar-item][aria-current="page"]:visible')
  await expect(current).toHaveCount(1)
  await expect(current).toContainText('Riwayat penjualan')
})
