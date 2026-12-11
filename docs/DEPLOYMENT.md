# Deployment

How Tokolio (umkmall-pos) is built, deployed and operated in production. Everything here is the
discipline for the live environment; a deploy must not drift from it.

## Overview & architecture

Tokolio is a Node 22 monorepo of four deployable services, plus one PostgreSQL instance per service
that keeps its own database.

| App | Stack | Serves | Port |
|-----|-------|--------|------|
| `pos-web` | TanStack Start + nitro (node-server) | the POS application (UI) | 3000 |
| `pos-api` | NestJS | the POS backend / REST API | 3000 |
| `payment-api` | NestJS | payment ledger (cash, EDC, Xendit) | 3001 |
| `tokolio-web` | Astro (static) + nginx | the marketing site | 80 |

```
            Cloudflare DNS (proxied-off, A → 5.223.60.108)
                              │
                        Coolify / Traefik (HTTPS, Let's Encrypt)
        ┌──────────────────────┼───────────────────────┐
  tokolio.com/app.tokolio.com  │                api.tokolio.com
        └── tokolio-web ──┐    │   ┌── pos-api ──┐
                     pos-web ───┘   └───► umkmall-pos-db (Postgres, db=pos)
                          │                    payment-api ──► umkmall-payment-db (db=payment)
                     (internal, no public domain)
```

Services reach each other over the Docker `coolify` network by the database container name. Only
`tokolio-web`, `pos-web` and `pos-api` get a public domain; `payment-api` stays internal until the
payment gateway (Xendit) is enabled and its webhook needs a public URL.

## Domains

All DNS lives in the Cloudflare zone **tokolio.com** (zone `7cdf7defac24005de0f9665888d8fec6`),
DNS-only (grey cloud, `proxied:false`) — Traefik terminates TLS with Let's Encrypt.

| Domain | Points to (A/CNAME) | App |
|--------|---------------------|-----|
| `tokolio.com` | `5.223.60.108` | `tokolio-web` (marketing) |
| `www.tokolio.com` | CNAME → `tokolio.com` | `tokolio-web` |
| `app.tokolio.com` | `5.223.60.108` | `pos-web` (POS app) |
| `api.tokolio.com` | `5.223.60.108` | `pos-api` (`/health` → `{"status":"ok"}`) |

`payment-api` has **no** public domain (internal only). When Xendit is enabled it needs a public,
HTTPS webhook URL — add one (e.g. `pay.tokolio.com`) at that point.

## Host & infrastructure

- One Coolify v4 host (this box, forward proxy **Traefik**, Let's Encrypt via HTTP-01).
- Coolify project **"Tokolio (UMKMall POS)"** (`ck2yotubg0w9xsvb5riuowuu`), environment `production`.
- Every app is a Coolify `dockerimage` app: image name `127.0.0.1:5000/<name>:latest`, pulled from a
  local registry on the host (port `127.0.0.1:5000`, registry `registry:2`). There is no public
  image registry — images are built on the host and pushed locally, which is why CD must run on a
  self-hosted runner (a GitHub-hosted runner cannot reach `127.0.0.1:5000`).
- Two Coolify PostgreSQL databases (postgres:18-alpine):
  - `umkmall-pos-db` — database `pos`, role `pos_app`, schema `pos` (owner).
  - `umkmall-payment-db` — database `payment`, role `payment_app`, schema `payment` (owner).

## Building & deploying — `scripts/deploy.sh`

`scripts/deploy.sh` builds the four images, pushes them to the local registry and queues a Coolify
deploy for each app. It is idempotent and is the single source of truth for a release. Run it from
the repo root:

```bash
export COOLIFY_TOKEN=<Coolify API token>
export APP_URL=https://app.tokolio.com        # optional; baked into tokolio-web
bash scripts/deploy.sh
```

It builds:

| Image | Dockerfile | Notes |
|-------|-----------|-------|
| `umkmall-pos-api` | `apps/pos-api/Dockerfile` | |
| `umkmall-payment-api` | `apps/payment-api/Dockerfile` | |
| `umkmall-pos-web` | `apps/pos-web/Dockerfile` | nitro `node .output/server/index.mjs` |
| `umkmall-tokolio-web` | `apps/tokolio-web/Dockerfile` | Astro `dist/` served by nginx (`apps/tokolio-web/nginx.conf`) |

Both web Dockerfiles build at the **repo root** context (`docker build -f <path> .`) and copy the
workspace packages (`@umkmall/ui`, `@lapak/ui`) as source. `.dockerignore` keeps the build context
small.

After a deploy, verify with:

```bash
curl -s https://api.tokolio.com/health      # → {"status":"ok"}
curl -sI https://app.tokolio.com/           # → 200
curl -sI https://tokolio.com/               # → 200
```

## Databases (provisioning & migrations)

The role/schema bootstrap is **not** done by the containers; it is run once per environment by an
owner, before the first migration:

- `pos` DB: connect as superuser, then
  `psql -d pos < ops/local-public-users.sql` (public.users stub + RLS, needed for the tenant FK),
  then `psql -d pos < ops/pos-role.sql` (role `pos_app`, schema `pos`, grants), then set the
  password and `ALTER ROLE pos_app SET search_path = pos, public;`.
- `payment` DB: `CREATE DATABASE payment;` then `psql -d payment < ops/payment-role.sql`.

Migrations run as the app role into its own schema:

```bash
DATABASE_URL=postgres://pos_app:$PWD@...:5432/pos node dist/db/migrate.js      # apps/pos-api
DATABASE_URL=postgres://payment_app:$PWD@...:5432/payment node dist/db/migrate.js
```

## Environment variables

Set every var as a **runtime** var on the Coolify app (`is_runtime:true`, `is_buildtime:false`);
only `PUBLIC_*` in `tokolio-web` is baked at build time.

### `pos-api`
| Var | Required | Value |
|-----|----------|-------|
| `DATABASE_URL` | yes | `postgres://pos_app:***@<pos-db-container>:5432/pos` |
| `NODE_ENV` | yes | `production` (kills dev sign-in & test payment methods) |
| `POS_SESSION_SECRET` | yes | ≥32 chars |
| `POS_SERVICE_KEY` | yes (gen) | must **equal** the value configured on UMKMall's backend |
| `UMKMALL_WEB_URL` | no | `https://umkmall.id` |
| `UMKMALL_API_URL` | no | owner WhatsApp OTP sign-in (`https://api-production-338c.up.railway.app`; unset = off) |
| `PORT` | no | `3000` |
| `AI_PROVIDER` | no | `router` (Kenari); `off` disables Asisten |
| `AI_ROUTER_URL` | if router | `https://kenari.id/v1` |
| `AI_ROUTER_TOKEN` | if router | Kenari API key |
| `AI_ROUTER_MODEL_CHAT` | if router | e.g. `deepseek-v4-pro` |
| `AI_ROUTER_MODEL_LIGHT` | if router | e.g. `deepseek-v4-1-flash` |
| `AI_ROUTER_PRICE_CHAT` / `AI_ROUTER_PRICE_LIGHT` | if router | USD per 1M tokens, `in/out` |
| `COMPOSIO_API_KEY` | no | Asisten connectors (Gmail, Sheets, …) |

### `payment-api`
| Var | Required | Value |
|-----|----------|-------|
| `DATABASE_URL` | yes | `postgres://payment_app:***@<payment-db-container>:5432/payment` |
| `NODE_ENV` | yes | `production` |
| `PAYMENT_SERVICE_KEY` | yes | ≥16 chars, shared with callers |
| `PORT` | no | `3001` |
| `PAYMENT_GATEWAY_MODE` | no | `fake` (local only) → set `sandbox`/`live` with Xendit keys when enabling online payments |

### `pos-web`
| Var | Required | Value |
|-----|----------|-------|
| `NODE_ENV` | yes | `production` |
| `POS_API_URL` | yes | `https://api.tokolio.com` |
| `UMKMALL_WEB_URL` | no | `https://umkmall.id` |
| `PORT` | no | `3000` |
| `POS_HELP_WHATSAPP` / `POS_HELP_URL` | no | the support address shown on Pembayaran Online |

### `tokolio-web`
Build-time only: `PUBLIC_APP_URL=https://app.tokolio.com` (where **Coba gratis** leads),
`PUBLIC_HELP_WHATSAPP` (optional). No runtime vars.

## CI/CD

`.github/workflows/deploy.yml` deploys to production **only after the `CI` workflow is green on
`main`** (via `workflow_run`), and is also triggerable manually. It runs
`bash scripts/deploy.sh`.

Requirements to make it active:
1. Repo secret `COOLIFY_TOKEN` (a Coolify API token).
2. A self-hosted runner on the Docker/Coolify host with the label `umkmall-pos` (a GitHub-hosted
   runner cannot reach the local registry).

Until both exist, deploys are manual: run `bash scripts/deploy.sh` on the host.

## Production-life notes

- **Login** in production is WhatsApp OTP through `UMKMALL_API_URL`; the dev "Masuk (pengembangan)"
  login is disabled by `NODE_ENV=production`. No flight to `UMKMALL_API_URL` means no sign-in.
- **Online payments (Xendit)** are off: `pos-api` has no `PAYMENT_API_URL`, so sales complete in
  one step. Enabling means `payment-api` needs `XENDIT_SECRET_KEY` + `XENDIT_WEBHOOK_TOKEN`,
  `PAYMENT_GATEWAY_MODE=sandbox|live`, a public webhook URL, and `PAYMENT_API_URL` (+
  `PAYMENT_SERVICE_KEY`) on `pos-api`. `AI_CREDIT_PURCHASES_ENABLED` stays off until the legal gate
  is lifted (UMK-1977).
- **Asisten POS** is `AI_PROVIDER=router` (Kenari). Buying credits is gated; stores get free monthly
  credits (`AI_FREE_CREDITS_MONTHLY`).
- `POS_SERVICE_KEY` is shared with UMKMall; changing one side without the other breaks
  `/internal/tenants/purge` and purge integration.
- `POS_TRUSTED_PROXIES` defaults to `0`; raise it only when you model every edge proxy in front of
  `pos-api` (it guards per-device pairing caps).

## Troubleshooting

- **All three sites down but containers up** → check the Traefik router / whether the domain's DNS
  record still points at this host.
- **`api.tokolio.com` sits on the Traefik default cert** → the initial ACME run happened before DNS
  resolved; restart the app (`POST /applications/{uuid}/restart`) now that DNS is live.
- **`password authentication failed`** → tests reset role passwords; re-run the `ALTER ROLE ... PASSWORD`
  step.
- **Image not updating after `deploy.sh`** → `dockerimage` apps do not rebuild on git push; the script
  rebuilds + pushes, then must be followed by the Coolify deploy (which it does).
- **Assistant answers nothing** → confirm `AI_ROUTER_TOKEN` and that the model id exists:
  `curl -H "Authorization: Bearer $KEY" https://kenari.id/v1/models`.
