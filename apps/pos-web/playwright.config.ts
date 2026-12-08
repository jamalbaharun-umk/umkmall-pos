import { defineConfig, devices } from '@playwright/test'
import { POS_WEB } from './e2e/support/env'

// Browser end-to-end suite (UMK-1975, plan docs/plans/2026-12-08-001-feat-umk-1975-browser-e2e-plan.md). The global
// setup builds its own databases and starts payment-api, pos-api and the built pos-web; run `npx turbo build` first.
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  outputDir: './test-results/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]] : 'list',
  use: {
    baseURL: POS_WEB,
    locale: 'id-ID',
    timezoneId: 'Asia/Jakarta',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    // The phone runs the specs that are about a phone: the till, the screen sweep and the button rows.
    { name: 'phone', use: { ...devices['Pixel 7'] }, grep: /@phone/ },
  ],
})
