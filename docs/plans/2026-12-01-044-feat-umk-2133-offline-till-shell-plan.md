---
title: "feat: the till opens with no signal (offline shell, off-till-08)"
type: feat
status: done
date: 2026-12-01
unit: U4
---

# The till opens with no signal

## Goal

Persona offline round, off-till-08 (major). A cashier queued a sale, lost signal and reloaded `/kasir`. The browser
showed its own error page ("Aplikasinya mati pas sinyal hilang"). The till, with its products, prices and the queue of
unsent sales, must open with no network.

## Boundaries

This plan covers only how the till opens offline. The thread "Build POS features" owns the queue itself: the quote
gate, the second sale, the kasbon limit, the messages, QRIS and the panel. That split was agreed on 1 Dec 2026.

## Design

- `apps/pos-web/public/sw.js` is a service worker at `/sw.js`, registered by the root in production builds only.
- **Navigation to `/kasir`** is network first.
  - When an online load answers the till's HTML, the worker keeps that page. The page already carries the root's
    `Me` and `loadCashier` data (shift, products, prices, methods), dehydrated by TanStack Start.
  - The worker also keeps every `/assets/` file the page names.
  - When the network fails, the worker serves the kept page and the app hydrates from it. The queue reads
    localStorage, as it does today.
- **A till reached by an in-app link** makes no navigation request, so the page asks the worker for a fresh copy each
  time `/kasir` opens online (`refreshTillCopy`).
- **`/assets/*`** is cache first. The files are hashed, so they never change.
- **Everything else goes to the network untouched:** server functions, every other page, every non-GET request and
  other origins. The queue sees a lost connection exactly as before.
- **Privacy.** `POST /keluar` and `POST /masuk/*` delete the copy, so signing out, switching cashier or signing in
  clears it. So does a `/kasir` load that redirects away or answers 401 or 403. The HTML carries no token, because
  the session cookies are httpOnly. This was checked on the served page.
- **Offline boot noise.** The guide provider no longer opens "Gagal memuat panduan" when the device is offline. It
  already loads again on `online`.

## Definition of Done

- [test] `src/lib/offline-shell.test.ts` runs `sw.js` in a sandbox with an in-memory Cache Storage. It checks four
  rules:
  - an online `/kasir` is kept with its assets and served offline, query string included;
  - with no copy, the request fails as before;
  - sign-out, sign-in and a redirect delete the copy;
  - server functions, other pages and other origins are left alone.

  Proved red twice: once with the offline answer removed, once with the sign-out deletion removed. Both restored.
- [qa] Production build, Playwright, seeded store:
  - reached `/kasir` by a sidebar link, went offline and reloaded: the full till renders (products, prices), with no
    error dialog and no page error;
  - queued a cash sale ("Simpan tanpa sinyal"), reloaded offline: "Penjualan belum terkirim (1)" is shown; back
    online the queue empties and the sale is in pos-api (#9, Rp4.000);
  - after `POST /keluar` the copy is gone and an offline `/kasir` fails again.
- [cmd] lint, typecheck, pos-web vitest and build.

## Found for "Build POS features" (not changed here)

- Offline, the quote gate keeps "Lanjut ke pembayaran" disabled: "Harga satuan dan grosir belum bisa dicek ke
  server". A new cart cannot be paid until that gate allows offline.
- Paying offline opens "Gagal menyimpan penjualan" over the pay sheet before "Simpan tanpa sinyal" can be pressed.

## Follow-ups (review of PR 201)

- A page from a new deploy prunes the old build's cached files (the first script names the build).
- A refresh still in flight when the person signs out or in is not stored after it (an epoch per sign-in/out).
- The offline copy keeps the page's own response headers.
- It drops `Content-Encoding`, `Content-Length` and `Transfer-Encoding` (review of PR 204): the body is stored
  decoded, so a compressed answer's transfer headers would no longer describe it.

## Not done

- A session that expired (not signed out) stays viewable offline until the device is online again: the copy is
  deleted on the first online `/kasir` load that redirects, not by the clock. Nothing can be sent with it.
- Not checked on a deployed host yet (no deploy): open `/kasir` offline once behind the real proxy and CDN.
- Only `/kasir` opens offline. Other pages still show the browser's page.
