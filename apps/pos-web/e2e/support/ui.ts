import { expect, type Locator, type Page } from '@playwright/test'

/** Picks `option` (text or first) from a @umkmall/ui select. */
export async function choose(page: Page, combobox: Locator, option?: string | RegExp) {
  await combobox.click()
  const opt = option === undefined ? page.getByRole('option').first() : page.getByRole('option', { name: option })
  await opt.click()
}

/** The success toast every action shows (owner rule: success toast, failure dialog). */
export async function expectToast(page: Page, text: string | RegExp) {
  await expect(page.getByRole('region', { name: /Notifications/ }).getByText(text).first()).toBeVisible()
}

/** The failure dialog ("Gagal …") with its explanation; closes it with "Mengerti". */
export async function expectFailure(page: Page, title: string | RegExp, detail?: string | RegExp) {
  const dialog = page.getByRole('dialog', { name: title })
  await expect(dialog).toBeVisible()
  if (detail) await expect(dialog.getByText(detail).first()).toBeVisible()
  await dialog.getByRole('button', { name: 'Mengerti' }).click()
}

/** Types digits on a till keypad ("000" is one key). */
export async function keypad(scope: Locator, keys: string[]) {
  for (const key of keys) await scope.getByRole('button', { name: key, exact: true }).click()
}

/** A money-out or large-amount check ("Periksa jumlahnya") the screen may ask before saving: answers yes. */
export async function confirmAmount(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Periksa jumlahnya' })
  await dialog.getByRole('button', { name: /^Ya,/ }).click()
}

/** Text that the screen draws in separate boxes ("Total" and "Rp125.000"): matched with or without a space between. */
export function loose(text: string): RegExp {
  return new RegExp(text.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*'))
}
