# Asisten POS A2: chat engine (ask)

Refs: UMK-1924. Follows [2026-12-11-001](2026-12-11-001-feat-umk-1924-assistant-provider-quota-plan.md) (A1).

## Goal

Any signed-in person at the store (owner, admin, cashier) asks the assistant about the store in Indonesian and gets an
answer built only from the POS's own figures. Read only in this unit: no tool writes anything (A3 adds recording with
a confirm card). The answer streams in AI SDK's UI message stream, so pos-web's `useChat` can render it.

## Design

- Engine: Mastra `Agent`, self-hosted as a library inside pos-api (`src/assistant/engine.ts`, the one file that imports
  Mastra). No Mastra memory, storage, Studio or Cloud: the screen sends the conversation; nothing of it is kept.
  Mastra's own logger is replaced by its noop logger (it prints provider error bodies). `maxRetries: 0`.
- Model: `assistantModel(env, 'chat')` (A1 switch, `anthropic` or `router`).
- Tools (`src/assistant/tools.ts`): read tools over loopback with the asker's own bearer token, so every route's own
  permission and tenant rules apply. Each tool also names the permission it needs; the model is offered only the tools
  the asker holds. Tool output drops phone, address, email and WhatsApp keys and is capped at 24,000 characters.
- Route `POST /assistant/chat` (owner and staff sessions; agent and helper sessions 403): body is useChat's
  `{ messages }` (text parts only, last one from the user, at most 40 messages, 4,000 characters a message, 40,000 in
  all; 422 otherwise). 404 `assistant_off` when `AI_PROVIDER=off`. 20 turns a minute per person (429).
- Quota: holds up to 10 credits before the call (402 `quota_exhausted` when none), charges the run's real tokens
  after (before the stream ends, so the next quota read counts it), releases the hold when the run failed or used
  nothing.
- Errors: never the provider's message. Before the stream starts: 503 `assistant_unavailable`; during it: every
  chunk's `errorText` is replaced by fixed words (`safeChunk`).

## Definition of Done

- [test] owner question runs a tool and answers; ledger row with provider, model, tokens, cost, free credit used
- [test] a cashier is offered only the tools their permissions allow; the owner gets the report tools
- [test] 402 with no credits, 422 bad body, 403 agent session: the model is never called
- [test] router failure: the answer never contains the router's message, the hold is released (revert-red: without
  `safeChunk` the router's message reached the screen)
- [test] `AI_PROVIDER=off` answers 404 `assistant_off` and holds nothing
- [cmd] lint, typecheck, pos-api tests, build; built CJS `dist/assistant/engine.js` loads Mastra

## Not in this unit

Write tools and confirm card (A3), chat screen (UI, design 73 v5), buying credits (A4), proactive notes (A5).
