# tokolio-web

[← Back to the project README](../../README.md)

The marketing site for tokolio.com (Astro, static): home, a free HPP calculator (`/kalkulator-hpp`, the same
arithmetic as pos-api's recipes), assistant credit prices (`/harga`), contact, and holding pages for privacy and terms. Plan: `docs/plans/2026-12-11-007-feat-umk-1924-tokolio-site-plan.md`.

```bash
npm run dev -w tokolio-web        # http://localhost:3201
npm run build -w tokolio-web      # static files in apps/tokolio-web/dist
npm test -w tokolio-web           # HPP calculator arithmetic
```

Env (build time, public): `PUBLIC_APP_URL` (where "Coba gratis" leads), `PUBLIC_HELP_WHATSAPP` (digits; empty hides
the WhatsApp links). Brand files in `public/` come from the approved Tokolio brand kit; replace them there, not in pages.
Rules: no invented figures or testimonials, "Contoh" on every mock-up figure, "Segera" on anything not yet live.
