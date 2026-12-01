---
title: "fix: antislop audit of the till, payments, Riwayat, kas, kasir history and kasbon screens"
type: fix
status: done
date: 2026-12-01
unit: U4
---

# Antislop audit: till, payments, Riwayat, kas, kasir history, kasbon

## Goal

Every screen under `/kasir`, plus `/pengaturan/pembayaran-online`, `/metode-pembayaran`, `/perlu-ditinjau`,
`/kas-toko` and `/piutang`, passes the antislop checks at 360, 800 and 1280 px:

- no overflow;
- action buttons are 44 px and stay on one line;
- no text under 12 px;
- error codes are hidden from cashiers;
- grey and status text meets AA contrast;
- a held cart reads "Keranjang 3" in the "Keranjang ditahan" list.

The term and em-dash sweep (shift to kasir, piutang to kasbon, words in empty cells) is done by the thread
"Fix tablet, report and import retest findings". This plan does not touch those strings.

## Findings (browser audit, Playwright, seeded store)

| Check | Found | Fix |
|---|---|---|
| Contrast | Library ink `text-default-secondary` #93a2b0 is 2.6:1 on white, 2.4:1 on the page. It is used for labels, stock and summaries on every screen. | `app.css` overrides it to rgb(91 111 131), which is 4.8:1 on the page. |
| Contrast | The success badge ("Selesai", "Masih buka") is 3.2:1. The warning badge ("Belum lunas", "Kasbon (kredit)") is 2.0:1. | Success becomes rgb(8 118 96) and warning becomes rgb(150 95 5), both at least 5:1 on their badge. |
| Text size | Tables at `lg` use the library's `compact` density, which is 10 px. | Tables on these screens use `density="comfortable"`, which is 12 px. |
| Held carts | "Tahan T3 · 14.05" | Now "Keranjang 3 · 14.05", with the toast "Keranjang 3 ditahan". |
| Buttons | The Perlu ditinjau filters are 42 px. | They use `size="medium"`, which is 44 px. |
| Error codes | The error dialog already folds the code under "Rincian", and the screens show no raw code. | No change. |
| Overflow | None found at 360, 800 or 1280 px. | |

Left alone, and reported:

- Brand blue on #f6f6f6 is 4.2:1 (the active tab and links in the shell). This is a brand colour, not grey text.
- The calendar's weekday names are 11 px. They come from `packages/ui`, which is not edited here.
- Toolbar toggles at 36 px ("Lihat tabel", pager) are exempt under CLAUDE.md.

## Second pass (QR waiting, helper till, Buka kasir)

The payment-api was run with the fake gateway, then a QRIS sale and a VA sale were left waiting.

| Check | Found | Fix |
|---|---|---|
| Text size | Small badges ("Menunggu" in the waiting list, sale states, refund state, cart counts) are 10 px. | Badges on these screens use the default size, which is 12 px. |
| Buttons | "Salin nomor" on the VA screen and "Kembali ke pemilik" on the helper till are 42 px. | Both are now medium size, 44 px. |
| Contrast | The success toast is white on #0ea06e, which is 3.4:1. | `--surface-default-success` is set to rgb(8 118 96), which is 5.6:1. This is in the same guard test. |
| Buka kasir, /kasir/masuk | No finding at 360, 800 or 1280 px. | |

## Definition of Done

- [test] `src/styles/contrast.guard.test.ts`: every overridden ink is at least 4.5:1 on white, on the page and on its
  badge. Proved red with the library's warning value, then restored.
- [test] `-holds-helpers.test.ts` expects "Keranjang 3".
- [cmd] `npm run lint && npm run typecheck`, pos-web vitest (999) and build pass.
- [qa] Playwright audit of 15 routes at 3 widths: no finding left in scope.

## Files

- `apps/pos-web/src/styles/app.css` and `contrast.guard.test.ts`
- `apps/pos-web/src/routes/kasir/-holds-helpers.ts`, its test, and `index.tsx` (toast)
- Tables: `kasir/shift/*`, `kasir/kas-laci.tsx`, `piutang/*`, `perlu-ditinjau/index.tsx`, `kas-toko/*`,
  `pelanggan/-ui.tsx` (the shared ResourcePage behind Metode pembayaran)
- `README.md`: hold wording, release notes for the CSV format, shot 73 dropped
