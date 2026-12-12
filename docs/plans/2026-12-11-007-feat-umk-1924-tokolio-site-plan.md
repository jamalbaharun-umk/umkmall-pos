# Tokolio marketing site, phase 1 (tokolio.com)

Owner ask (2026-12-11, thread "Plan Tokolio marketing website"): a new service for tokolio.com, modelled on how
umkmall.id is built, highlighting the assistant linked to the POS, the connectors, HPP and cost, financial reports and
business health; modern and good-looking. Full plan (sitemap, sections, honesty rules, phases):
https://claude.ai/artifact/GiAJPQFkKNkdyMkrW2HFFg . Brand: owner-approved Tokolio identity (2026-12-11 08:12Z),
assets from the thread "Create Tokolio brand identity".

## Decisions

- Main call to action is "Coba gratis" from day one, linking to the app (`PUBLIC_APP_URL`, default
  https://app.tokolio.com). Owner decision 2026-12-11: so the site goes live only once the app is deployed there.
- `apps/tokolio-web`: Astro, static output only (no server, no store data, no cookies), Tailwind 4, Be Vietnam Pro
  self-hosted from `@fontsource`. Colours are the Lapak values (same as the brand tokens). Licence GPL-3 like the repo.
- No figure on the site is invented: screen mock-ups use the demo shop's numbers and say "Contoh"; connectors that
  have not run with real keys (Composio: Google, Meta, Canva; dynamic QRIS) are tagged "Segera"; no testimonials, no
  store counts, no "accepted by banks" claim; privacy and terms pages are a noindex holding text until legal writes them.
- The HPP calculator follows the app's rules (`apps/pos-api/src/recipes/cost.ts`, `suggest.ts`): waste is part of
  what is bought, labour per batch, fixed costs left out, price rounded up to Rp100. It runs in the browser only.
- `cookie@^2` is a direct dependency: Astro 7's prerenderer otherwise resolves the root's `cookie@0.7` (from express).

## Definition of Done

- [test] `src/lib/hpp.test.ts`: suggested price matches pos-api's `suggest.spec.ts` cases; waste, packaging, labour,
  incomplete lines and float noise.
- [cmd] `npm run typecheck -w tokolio-web` (astro check) 0 errors; `npm run build -w tokolio-web` builds 6 pages and
  the sitemap.
- [qa] Beranda, Kalkulator HPP and Harga at 375 px and 1280 px: no sideways scroll, no console error; calculator adds
  and removes a line, reads "20.000" and "0,1", shows the margin of a current price and a loss.

## Files

`apps/tokolio-web/**` (pages: `/`, `/kalkulator-hpp`, `/harga`, `/kontak`, `/privasi`, `/syarat`), `commitlint.config.js`
(scope `site`). Env: `PUBLIC_APP_URL`, `PUBLIC_HELP_WHATSAPP` (empty hides every WhatsApp link).

## Not in this phase

Feature and per-business pages, health check quiz, articles, English, PostHog with consent, hosting and DNS for
tokolio.com, real app screenshots (the app still says "UMKMall POS"), Tokolio subscription price (owner).

## Phase 2 (same day, owner "percepat")

- Feature pages `/fitur` and `/fitur/<slug>` (asisten-ai, koneksi, hpp, keuangan, kesehatan-usaha, kasir) and
  business pages `/untuk` and `/untuk/<slug>` (warung-makan, kedai-kopi, bakery, toko-kelontong, restoran), all from
  `src/lib/content.ts`. Restaurant tables and open bill are not built: tagged "Segera".
- `/cek-kesehatan-usaha`: five of the app's seven measures from answers a visitor knows (`src/lib/health.ts`, limits
  copied from `apps/pos-api/src/business-health/standard.ts` 2026-12-08.3). Margin and "Harga modal terisi" need the
  app's records and are left out. Never a credit score; nothing is sent.
- Header: Fitur, Untuk usaha, Kalkulator HPP, Cek kesehatan, Harga. Review nit from PR 305: `MAX_WASTE`.

DoD: [test] `health.test.ts` pins each limit at its edges; [cmd] astro check 0 errors, build 20 pages; [qa] new pages
at 375 and 1280 px without sideways scroll or console errors, every internal link answers 200, the check turns
"Perlu diperbaiki" for 15% kasbon past 90 days and 10 recorded days of 30.

## Phase 3: AI photos (owner 2026-12-12/13)

Owner: realistic AI photos with Tokolio in them, umkmall.id-style use cases, Tokolio screens on the phones, and a
blurred photo behind the sign-in page.

- Nine photos made with Figma AI (owner's personal Figma team), Indonesian sellers in their shops. On five, a
  Tokolio screen (Lapak colours, demo figures) is warped onto the phone or tablet in the photo: kasir on a phone
  (warung) and on a tablet (kedai kopi), HPP recipe, Asisten POS chat, the evening sales summary. Files in
  `public/foto/<name>-{640,1200}.webp`, listed in `src/lib/photos.ts`.
- Home: the hero shows the warung photo instead of the drawn scene; new "Satu hari di toko" row (morning assistant,
  midday kasir, afternoon HPP, evening summary), each card linking to its section. Feature and business pages show
  their photo beside the title.
- Honesty: every photo carries "Foto ilustrasi." and, with a screen on it, "Angka di layar adalah contoh." No photo
  is presented as a customer.
- Copy after PR 318: sign-up is with a Google account, not WhatsApp or a UMKMall account.
- Restaurant order type, ojol price, queue number, paket and kitchen tickets shipped (PRs 310, 311, 313, 314): their
  "Segera" tags are removed. Tables and open bill stay "Segera".
- pos-web: `components/sign-in-backdrop.tsx` puts the warung photo, blurred in the file (16 KB, 8 KB on a phone),
  under a deep purple veil (`bg-gradient-brand-end/55`, a token) behind the owner sign-in and the cashier PIN page.
  The card keeps its own opaque surface, so text contrast is unchanged.

DoD: [cmd] tokolio-web tests, astro check 0 errors, build 20 pages; pos-web `tsc` and vitest green; [qa] home,
`/fitur/hpp`, `/untuk/warung-makan` at 375 and 1280 px without sideways scroll or console errors; `/` and
`/kasir/masuk` show the backdrop, the phone loads the 640 px file.
