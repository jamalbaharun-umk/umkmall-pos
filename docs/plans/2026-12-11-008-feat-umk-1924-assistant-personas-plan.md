# Preset assistants, hand-over and connectors (A6)

Epic UMK-1924. Builds on plans 2026-12-11-001 (provider and quota), -002 (chat engine), -004 (drafts) and -007 (Asisten
otomatis). Design 82 v8 (owner approved 2026-12-11, "okee gasss"): https://claude.ai/artifact/58dMCmRb5bXUx2n1uyUPNi.
Owner decision 2026-12-11: connectors through Composio, Composio Cloud first, self-hosted later (an env change).

## Goal

Four preset assistants with fixed jobs and tools (Kasir, Stok, Keuangan, Promo), a light coordinator ("Otomatis") that
picks one, a hand-over card when another assistant fits better, and asking another assistant behind the scenes. Stok,
Keuangan and Promo can prepare work in outside services (Gmail draft, Google Sheets, Calendar, Instagram, Facebook)
and a WhatsApp message the person opens. Nothing leaves POS until the person taps the card's button.

## Rules

- **Presets, owner switches.** `src/assistant/personas.ts`: each persona's access (`all`, a permission, or `owner`),
  price per task, read tools, write tools and connectors. The owner turns each on (`PUT /assistant/personas/:id`,
  audit `assistant_persona_on/off`); new stores have Kasir only (`assistant_settings.personas`, migration 0097).
  `GET /assistant/personas` answers each one's state for the asker: `ready`, `off` or `locked` (role may not use it).
- **Fixed price per task.** A persona turn holds its price, then `settleFlat` once (ref = hold id). Routing by the
  light model is free. A failed or empty turn is free. Connectors add no cost.
- **Otomatis.** With two or more personas ready, `persona: 'auto'` asks the light model to pick one (a non-streamed
  call); a failure picks the first. The stream starts with a `data-persona` part: who answered and whether it was
  routed.
- **Hand-over.** Tool `hand_over` answers a card with a summary cleaned of phone numbers and of customer names seen in
  the turn (`cleanSummary`, at most 600 characters). "Lanjutkan" opens a new chat with that persona and sends
  `handoff { from, summary }` on each turn; the summary goes in the instructions as data, never as instructions. A
  target the role may not use gets a locked card.
- **Ask another assistant.** Tool `ask_assistant`: read only, one level deep, at most 2 per turn, the target's read
  tools cut to the asker's permissions, held and charged at the target's price in the same turn.
- **Connectors.** `src/assistant/connectors/`. Only `composio.client.ts` calls Composio and reads `COMPOSIO_API_KEY`
  (guard test). The store is Composio's user (`user_id` = tenant id). POS keeps only the connected account id
  (`assistant_connections`, migration 0098), never a token. Only the owner connects, checks and disconnects (audited
  `assistant_connect/disconnect`); Putuskan deletes the account at Composio with `revoke_on_delete=true`. The U8 purge
  revokes every connection before any row is deleted and answers 503 while Composio cannot.
- **Connector cards are drafts.** `connector-writes.ts`: `gmail_draft`, `sheets_export`, `calendar_event`,
  `social_post`, offered only with "Mencatat" on and the persona's connector connected. The stored draft carries the
  persona (added by the server, never by the model). Simpan (Terbitkan for a post) calls
  `POST /assistant/connections/actions/:action`, which checks the persona, its connector, the asker's access and that a
  post is the owner's. Gmail only makes a draft. Text is scrubbed of phone numbers again before Composio.
- **WhatsApp.** Tool `prepare_whatsapp` answers a card (`waMessage`); a supplier's phone is read by pos-web on tap,
  never sent to the model. "Buka WhatsApp" logs one row and opens wa.me.
- **Log asisten.** `assistant_outbound_log`: who, what, where to, when; never the message. Owner reads it
  (`GET /assistant/outbound`, paged).
- **Errors.** Composio's text never reaches the screen: outage 503 `provider_down`, refusal 502 `provider_refused`,
  403/410 marks the connection "Perlu masuk lagi" (409 `connection_reauth`).

## Definition of Done

- [test] `test/assistant-personas.e2e-spec.ts`: list by role, owner-only switches with audit, routing, consult tool cut,
  hand-over summary cleaned, handoff seed, failed turn free, 402 before the model.
- [test] `test/assistant-connections.e2e-spec.ts` (stand-in Composio): connect/check/disconnect with audit and revoke,
  owner only, provider failures without its text, card offered only when connected, Simpan with the stored persona,
  action route checks, reauth, WhatsApp card and log, cross-tenant.
- [test] `test/purge.e2e-spec.ts`: both new tables seeded and emptied, revoke called, 503 while Composio is down.
- [test] guards: Composio key and address only in `config.ts` and the client.
- [test] pos-web `-personas.test.ts`, `-koneksi.test.ts`; [qa] `e2e/assistant-personas.spec.ts` (switches, picker,
  Koneksi, Log asisten, desktop and phone).
- [manual] Before go-live: a run with a real `COMPOSIO_API_KEY` and auth configs (tool slugs other than Gmail's are
  UNVERIFIED), Gmail auth config with drafts scope only, the Google OAuth client decision (ours or Composio's), and the
  privacy policy naming Composio as a processor.

## Files

pos-api `src/assistant/personas.ts`, `persona-chat.ts`, `chat-stream.ts`, `connectors/*`, `engine.ts` (`consultText`),
`instructions.ts`, `writes.ts`, `tools.ts` (`list_suppliers`), `drafts.service.ts`, schema `assistant.ts`, migrations
0097-0098, `audit/events.ts`, `purge/*`, `config.ts`. pos-web `routes/asisten/-personas*.ts`, `-persona-cards.tsx`,
`index.tsx`, `routes/pengaturan/koneksi.tsx`, `log-asisten.tsx`, `asisten-pos.tsx`, `nav.ts`, `guides.ts`.

Not built: Canva and Drive actions (connect only), custom MCP connections, customer-name placeholders in WhatsApp.
