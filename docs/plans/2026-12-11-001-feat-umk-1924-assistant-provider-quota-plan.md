# Asisten POS, step 1: model provider switch and the quota ledger (A1)

Owner request, 2026-12-11 (thread "Bangun agentic langsung di POS"): an AI assistant inside the POS for every role
(owner, admin, cashier), that answers, records with confirmation and works on its own, beside UMKMall's Teman AI (MCP
stays). Use is limited by a quota the store buys (QRIS or any method). Engine: Mastra, self-hosted inside pos-api.
Chat UI: AI SDK (`useChat`) rendered with `@umkmall/ui`; no other screen moves. Models through Anthropic OR a model
router, switchable back and forth by env. Design and owner decisions K1 to K9 (all approved "setuju gasss"):
https://claude.ai/artifact/5FXXPs26Tm9oaZbacTgMi2

## Units

| Unit | Scope | This plan |
|---|---|---|
| A1 | Provider switch (env), quota ledger, free monthly credits, hold and charge | yes |
| A2 | Mastra agent in `src/assistant/`, read tools over loopback, `POST /assistant/chat` streaming, quota charged per call | next |
| A3 | Write tools with a confirm card, tools filtered by role permissions | after design |
| A4 | Buying credits: payment-api payee `platform` (UMKMall's own Xendit account, no `for-user-id`), packages, receipts | after design, Fable |
| A5 | Proactive: morning summary, alerts, promo hints (light model) | after design |

## Goal of A1

The server can talk to either provider and can count, hold and charge a store's credits, so A2 only wires the agent.

## Definition of Done

- [test] `AI_PROVIDER` is `off` by default; `anthropic` needs `ANTHROPIC_API_KEY`; `router` needs `AI_ROUTER_TOKEN`, both
  router models and both router prices; production needs an https router address. Boot errors name the variable only.
- [test] Switching `AI_PROVIDER` anthropic → router → anthropic yields each provider's own models and prices; the
  settings object never carries a key.
- [test] Keys are read only in `config.ts` and `src/assistant/model.ts` (guard, proven red once).
- [cmd] The built `assistantModel` makes an Anthropic model and a router (OpenAI-compatible) model for both tiers,
  and refuses when off (provider packages are ESM, loaded by dynamic import from CommonJS).
- [test] Credits: prices parsed to integer micro-USD; cost counts input, output, cache read (0.1x) and write (1.25x),
  rounded up; credits rounded up.
- [test] A store gets `AI_FREE_CREDITS_MONTHLY` once per store month (Asia/Jakarta); a new month writes `expiry` for
  the rest and a new `grant`.
- [test] A hold beyond the available credits answers 402 `quota_exhausted`; 30 holds at once never set aside the
  same credits (row lock, proven red once by removing it); an expired hold stops counting.
- [test] A charge draws free credits first, then paid; never below zero; the ledger adds up to the balance and keeps
  tokens, cost and credits due.
- [test] `GET /assistant/quota`: owner and cashier read their own store's quota; another store's hold is untouched by
  a release from store B; an agent session gets 403.
- [test] The purge test seeds the three new tables (they carry `tenant_id`, RLS on).

## Files

- `src/config.ts` (AI_* and ANTHROPIC_* variables), `.env.example`
- `src/assistant/credits.ts`, `provider.ts`, `model.ts`, `quota.service.ts`, `assistant.controller.ts`
- `src/db/schema/assistant.ts`, migration `0088_ai_credits`
- Tests: `src/assistant/credits.spec.ts`, `src/config.spec.ts`, `src/guards.spec.ts`, `test/assistant-quota.e2e-spec.ts`,
  `test/purge.e2e-spec.ts`

## Notes

- Credits are not rupiah; the rupiah price of a package (A4, K2) is set after measuring real conversations and must
  stay above `AI_CREDIT_COST_MICRO_USD`.
- Paid credits expire 12 months after purchase (K4): needs purchase rows, so it comes with A4.
- A per-staff daily limit is optional (owner setting) and comes with A2.
- Not exercised here: a real call to Anthropic or a router (no key in this environment).
