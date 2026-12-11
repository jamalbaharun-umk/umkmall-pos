# Asisten POS chat screen (A2, design 73 v5)

Epic UMK-1924. Builds on plans 2026-12-11-001 (provider and quota) and 2026-12-11-002 (chat engine). Design 73 v5,
approved by the owner on 2026-12-11: https://claude.ai/artifact/W12qWcb6456sJN9pyTriT6

## Goal

Every role (owner, admin, cashier) can ask the store's assistant a question from its own page, watch it work, stop
it, and always see the credits left. The screen uses AI SDK's `useChat` only, rendered with `@umkmall/ui` chat
compositions; no other screen moves to AI SDK and no AI Elements.

## Scope

- Route `/asisten` (`apps/pos-web/src/routes/asisten/`), nav entry "Asisten POS" after Dasbor, guide tour.
- `POST /asisten/chat`: same-origin relay to pos-api `POST /assistant/chat`, the browser's abort passed on so a
  stop reaches the model; body capped at 200 kB; pos-api errors passed through as `{ message, code }`.
- Quota line always shown: "Sisa kuota", warning at 20 credits or fewer, empty state (owner: buying is coming in A4;
  staff: ask the owner), composer off when empty or when the assistant is off.
- Turn view: "Berpikir N dtk", reasoning summary toggle, tool steps in plain words with their time, streamed text,
  "Hentikan", stopped note with "Coba lagi", "Salin".
- History: up to 30 conversations per person in scoped local storage (wiped at sign-out), Hari ini / Kemarin / date.
- Offline note; error dialog "Asisten belum bisa dihubungi" with "Kirim lagi".
- Every animation off under `prefers-reduced-motion`.

Out of scope (later units): write tools and the confirm card (A3), Bagus / Kurang tepat feedback, result cards,
buying credits and the receipt (A4), proactive notes (A5).

## Definition of Done

- [test] `-assistant.test.ts`: quota states, seconds text, request trimming to the server's caps, error parsing,
  history upsert and parse, day labels.
- [test] `scoped-store.test.ts`: chat history is wiped at sign-out.
- [test] `guides.test.ts`, icons guard, action-row guard pass with the new screen.
- [cmd] `npm run lint && npm run typecheck && npm test && npm run build` in pos-web.
- [qa] Playwright run against pos-api with a stand-in router, phone 390 px and desktop 1280 px: suggestion,
  streamed answer, stop, quota drops after each turn, no console errors.
