# pos-api

[← Back to the project README](../../README.md)

The business API of Tokolio: NestJS 11, Drizzle ORM, PostgreSQL (schema `pos`), zod validation. Used by
[pos-web](../pos-web/README.md); records payments in [payment-api](../payment-api/README.md).

## Run

```bash
npm run build -w pos-api
```

```bash
DATABASE_URL=postgres://pos_app:<key>@localhost:5544/pos npm run db:migrate -w pos-api
```

Then build and start it with the variables below ([full local setup](../../README.md#-installation)):

```bash
npm run build -w pos-api
NODE_ENV=development DATABASE_URL=... POS_SESSION_SECRET=... UMKMALL_WEB_URL=... POS_SERVICE_KEY=... npm run start -w pos-api
```

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | The `pos_app` role (created once by [`ops/pos-role.sql`](../../ops/pos-role.sql)) |
| `POS_SESSION_SECRET` | At least 32 characters; signs POS sessions |
| `UMKMALL_WEB_URL` | The agent session asks `/api/auth/me` there |
| `UMKMALL_API_URL` | Optional: owner WhatsApp sign-in through UMKMall's API |
| `POS_S3_*`, `POSTHOG_*` | Optional: images in an S3-compatible bucket; usage events |
| `POS_SERVICE_KEY` | Authenticates the tenant purge call |
| `POS_AGENT_SERVICE_KEY` | Optional, at least 32 characters, never the purge key. UMKMall's agent backend sends it on `POST /auth/agent/session` ([agent integration](../../docs/agent-integration.md)); unset = no agent sessions |
| `NODE_ENV` | `production` in production. `development` or `test` explicitly for the dev sign-in routes (unset refuses them) |
| `PAYMENT_API_URL`, `PAYMENT_SERVICE_KEY` | Optional. Without the URL, payments are not sent and sales finish in one step |
| `POS_TRUSTED_PROXIES` | Number of proxy hops in front, for device-pairing limits |
| `POS_STORAGE_DIR`, `PORT` | Image storage folder, port (default 3000) |
| `AI_PROVIDER` | Asisten POS: `off` (default), `anthropic` (needs `ANTHROPIC_API_KEY`) or `router` (any OpenAI-compatible router: `AI_ROUTER_URL`, `AI_ROUTER_TOKEN`, `AI_ROUTER_MODEL_CHAT`/`_LIGHT`, `AI_ROUTER_PRICE_CHAT`/`_LIGHT`). Each provider keeps its own model and price variables, so a switch is one variable and a restart |
| `AI_FREE_CREDITS_MONTHLY`, `AI_CREDIT_COST_MICRO_USD` | Optional: free credits per store month (default 100), and the model or connector cost one credit covers (default 3000 = USD 0.003; must stay below the cheapest package's rupiah per credit) |
| `AI_CREDIT_PAYMENT_METHOD`, `AI_CREDIT_PURCHASES_ENABLED` | Optional: buying credits through payment-api. Off outside development and test until the legal review (`fake_qris` is a boot error there) |
| `COMPOSIO_API_KEY`, `COMPOSIO_BASE_URL`, `COMPOSIO_AUTH_CONFIGS`, `COMPOSIO_CALL_COST_MICRO_USD` | Optional: the assistant's connectors through Composio. Unset = the connectors show **Belum tersedia** |
| `ASSISTANT_AUTO_INTERVAL_SECONDS` | Optional: how often Asisten otomatis makes due messages (default 300, 0 = off) |

See [`.env.example`](../../.env.example) for the rest.

## Modules

| Folder in `src/` | Main routes |
|---|---|
| `auth`, `tenancy` | `/auth/*`, `/tenant/me` |
| `staff` | `/staff`, `/roles`, `/staff/devices`, `/auth/pin` |
| `catalog`, `stock` | `/catalog/categories`, `/catalog/products`, `/stock/*` |
| `suppliers`, `purchasing`, `stock-opname` | `/suppliers`, `/purchasing/orders`, `/stock-opnames` |
| `sales`, `shifts`, `void` | `/sales`, `/shifts`, `/sales/:id/void`, `/sales/:id/refund`, `/void-pin` |
| `members`, `vouchers`, `receivables` | `/members`, `/vouchers`, `/receivables` |
| `payment-methods`, `payments-client` | `/payment-methods`, `/online-payments`, `/sales/:id/payment`, `/payment-sync/issues` |
| `store-cash`, `expenses`, `reports`, `store` | `/store-cash`, `/expenses`, `/reports/*`, `/store/profile` |
| `purge` | `/internal/tenants/purge` |
| `recipes`, `production` | `/recipes`, `/ingredient-costs`, `/production-runs` |
| `onboarding`, `guides`, `summaries`, `helper`, `audit` | `/onboarding`, `/guides/progress`, `/summaries`, `/helper`, `/audit-log` |
| `agent` | `/mcp`, `/agent/activity`, `/agent/access*` (UMKMall's agent, MCP) |
| `assistant` | `/assistant/chat`, `/assistant/quota`, `/assistant/drafts/:id/*`, `/assistant/settings`, `/assistant/credits/**`, `/assistant/auto/**`, `/assistant/connections*`, `/assistant/outbound` (Asisten POS: Mastra engine, preset assistants, credits, drafts, Composio connectors, Asisten otomatis) |
| `restaurant`, `kitchen` | `/restaurant/settings`, `/restaurant/setup*`, `/restaurant/order-types/report`, `/kitchen/stations`, `/sales/:id/kitchen-tickets` (Mode restoran) |
| `catalog` (menu options, paket) | `/catalog/option-groups`, `/catalog/products/:id/option-groups`, `/catalog/products/:id/bundle-items` |
| `business-health`, `insights`, `promo-results`, `buyer-sources`, `storefront`, `holds`, `cash-corrections` | Kesehatan usaha and the Rapor usaha PDF, agent insights, Hasil promosi, Omzet per asal pembeli, Etalase flags, held carts, cash corrections |

## Test

Needs Postgres (`npm run db:up`). Use your own test database name if others run tests at the same time.

```bash
PGTEST_DB=pos_mine npm test -w pos-api
```

## Rules

The tenant comes from the session only; money is integer rupiah; the server computes prices; invalid input answers 422;
actions are gated by permissions. The full list is in [CLAUDE.md](../../CLAUDE.md).

## Libraries

NestJS 11, Drizzle ORM, `postgres`, zod, `jose`, RxJS, the MCP SDK, Mastra with the AI SDK providers (Anthropic and
OpenAI-compatible), PDFKit, `@signpdf`, the AWS S3 client; Jest (run with `--experimental-vm-modules` for the ESM
assistant packages), Supertest, ESLint.
