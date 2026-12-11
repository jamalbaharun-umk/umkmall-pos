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
