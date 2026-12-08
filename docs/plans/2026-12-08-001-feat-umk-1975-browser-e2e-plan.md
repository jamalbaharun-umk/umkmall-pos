# UMK-1975: automated browser end-to-end tests for every POS feature

Owner request (8 Dec 2026): a complete plan for automated end-to-end tests, executed, every feature covered and
every test green. Until now the browser flows were checked only by hand (Mac QA and persona rounds); the API e2e
suites (pos-api 89 files, payment-api 10) and the unit tests never open a page.

## Goal

A Playwright suite in `apps/pos-web/e2e/` that starts the whole stack from a fresh database (Postgres, pos-api,
payment-api with the fake gateway, the built pos-web), drives the real screens in Chromium at a phone and a desktop
size, and runs in CI on every push and pull request.

## Approach

- **Harness** (`e2e/global-setup.ts`, `e2e/global-teardown.ts`, `e2e/support/env.ts`): creates its own databases (`pos_e2e`, `payment_e2e`;
  `E2E_DB` overrides) on the Postgres of `PGTEST_HOST`, runs `ops/local-public-users.sql`, `ops/pos-role.sql`,
  `ops/payment-role.sql` and both migrators exactly as the API tests do, then starts payment-api (fake gateway,
  `NODE_ENV=test`), pos-api (`NODE_ENV=test`, `PAYMENT_API_URL` set) and the built pos-web on their own ports
  (`E2E_PORT_BASE`, default 3300). Nothing of a developer's own `pos` database is touched.
- **Stores** (`e2e/support/fixtures.ts`; seed for the screen sweep in `e2e/support/seed.ts`): every spec makes its own store (a fresh `public.users` row, then pos-api
  `POST /auth/dev/sign-in`) and puts the session in the `pos_session` cookie, so specs never share data and can run
  in parallel. Setup that is not the subject of a test (products, staff, an open shift) is done through pos-api's
  REST routes; the subject itself is always done through the screen.
- **The real sign-in button** is covered once: pos-web is started with `POS_DEV_USER_ID`, and the auth spec presses
  "Masuk (pengembangan)".
- **Assertions** are on what a user sees (role, label, Indonesian copy), plus the server's answer where money is
  involved (a sale's total, stock after a sale, a shift's expected cash).
- **Projects:** `desktop` (1280×800) runs every spec; `phone` (Pixel 7) runs the tests tagged `@phone` (till, screen
  sweep, offline, onboarding, variants).

## Coverage map (spec → features)

`@phone` in a test name also runs it on the `phone` project.

| Spec | Features |
|---|---|
| `auth.spec.ts` | signed-out redirect, dev sign-in button, httpOnly session cookie (no token in page script), sign-out |
| `screens.spec.ts` | every route of `routeTree.gen.ts` (server-only routes excepted) opens for the owner with seeded data: no error state, a page title, no sideways scroll, no script error; desktop and phone |
| `onboarding-variants-store-cash.spec.ts` | Mulai from a template and the quick price screen; a size variant sold from the till's variant picker (only that size loses stock); a collector's kasbon cash held outside the drawer, received in Kas toko, Riwayat setoran |
| `catalog.spec.ts` | categories add/rename/delete, product create/detail/edit, required-field error, list search and stock filter, CSV import |
| `till.spec.ts` | cash sale with keypad and change, receipt, stock after sale, short cash refused, product search, receipt page and void with the owner PIN (wrong PIN refused, stock back) |
| `till-extras.spec.ts` | opening cash card, hold and reopen a cart, line discount in rupiah, the >30 % discount PIN gate approved by the owner's PIN |
| `kasbon.spec.ts` | kasbon sale at the till, instalment, settle in full, shift totals, kasbon report |
| `shift.spec.ts` | Kas laci cash in and out (with the amount check), close the day with counted cash and a difference reason, session history |
| `resources.spec.ts` | debit method and EDC sale, customers (add, pick at the till, duplicate phone refused), voucher used at the till, suppliers |
| `purchasing.spec.ts` | purchase paid in full outside the drawer (stock in), purchase paid later and the supplier payment |
| `stock.spec.ts` | stock count with shrinkage and its history, "Isi daftar" |
| `recipes.spec.ts` | recipe with ingredients and portion cost, production run moves stock |
| `expenses.spec.ts` | expense from the drawer (shift total) and from outside, required amount |
| `reports.spec.ts` | dashboard, sales/product/cashier/purchase reports with ranges, profit and loss, PDF and CSV downloads, sales-and-expenses chart |
| `staff.spec.ts` | add a cashier with a PIN, pair a till device by code, cashier signs in and sells (sale carries the cashier), role limits, role permission switches, PIN mismatch |
| `settings.spec.ts` | store profile and receipt header, tax, owner PIN (Keamanan) and weak PIN refused, activity log, assistant switch, guides replay |
| `online-payment.spec.ts` | fake-gateway QRIS sale paid by the gateway, switch to cash, cancel the waiting payment (stock back), Pembayaran Online screen |
| `offline.spec.ts` | cash sale without signal kept on the device ("belum terkirim") and sent when the signal returns; desktop and phone |
| `tenancy.spec.ts` | store B opens store A's product, sale, receipt and purchase URLs and gets the not-found page, never A's data |

## Result (8 Dec 2026)

- 71 tests (desktop + phone), three full runs in a row green, about 2 minutes each with 4 workers.
- Revert-red: breaking the Voucher screen made `screens.spec.ts` fail on `/voucher`; restored, green.
- **Bug found and fixed:** at desktop width the online-payment waiting dialog put its three buttons in one row that
  did not fit, pushing "Batalkan pembayaran" outside the dialog, under the overlay, where it could not be pressed. The
  row is now `ActionRow stacked` (`routes/kasir/-online-pay.tsx`); `online-payment.spec.ts` checks the button sits
  inside the dialog and works (revert-red: without the fix the button sat outside the dialog).
- Seen, not changed: "Mulai jualan" on the price screen reloads the page into the till, so its "n harga disimpan"
  toast is never seen.

## Definition of Done

- [cmd] `npm run e2e -w pos-web` starts the stack from nothing and every spec passes, desktop and phone projects.
- [cmd] The suite passes three runs in a row (no flaky test) locally.
- [cmd] CI runs it in its own job (`e2e`) on every push and pull request; the report is uploaded on failure.
- [test] Every screen in the route tree is opened by `screens.spec.ts` (the spec reads the route tree, so a new
  screen is covered or fails the spec).
- [test] Revert-red: one guard (the screen sweep) is proven by breaking a screen and restoring it.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build` still pass.
- [manual] The plan's coverage map is the list of specs that exist.

## Files

- `apps/pos-web/playwright.config.ts`, `apps/pos-web/e2e/**` (new), `apps/pos-web/package.json` (`e2e` script,
  `@playwright/test`), `.github/workflows/ci.yml` (job `e2e`), `apps/pos-web/tsconfig.json` if the e2e folder needs it.
- No product code changes unless a test finds a bug; each such fix is its own commit with its own test.

## Not covered (and why)

- WhatsApp OTP sign-in against UMKMall (needs UMKMall's apps/api; covered by pos-api's `otp-sign-in` e2e with a stub).
- A real Xendit test-mode run (needs the owner's test keys); the fake gateway stands in.
- A real camera barcode scan (no camera in CI); the typed-barcode path is covered.
- Printing to a thermal printer; the receipt page is covered.
- A cashier device in real offline mode across a reload (service worker cache); the in-page queue is covered.
