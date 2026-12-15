# G5a Tombol bicara and G5b "Sudah bisa di Tokolio"

Units G5a and G5b of the growth plan (owner 2026-12-15, "lakukan semua poin"). Design 87 (persona round 2: 100%,
0 blockers). Refs: UMK-1924 U5.

## Goal

G5a: an owner or cashier with busy hands speaks to Asisten POS instead of typing. G5b: 8 of the 13 features personas
asked for already exist; the assistant and Panduan point to them instead of letting people think they are missing.

## Rules

- **Speech stays on the device's speech service.** The browser's own `SpeechRecognition` (`webkitSpeechRecognition`),
  `id-ID`, one phrase at a time; the words go into the chat box after what was typed, and nothing is sent before
  **Kirim**. No audio reaches pos-api; no new dependency, no cost. No support (Firefox, some in-app browsers): no button.
- **States in words** (design 87): listening, not heard, microphone refused, no signal; the bad ones end in "ketik
  saja". No signal also turns the mic off (the chat already says it needs signal).
- **Honest note** under the box: the phone's speech service hears the voice (Google on most Android phones), Tokolio
  keeps no recording; the text goes to Tokolio's AI provider; chat history stays on this device (design 87 V2, V10).
- **"Sudah bisa di Tokolio":** one list in pos-web (`routes/pengaturan/-already.ts`: title, words, screen, link,
  permission) shown as a paged panel in **Panduan**, each card only to people who can open its screen; pos-api's
  `src/assistant/features.ts` puts the same screens into the assistant's standing instructions. Tests keep both lists
  and the navigation in step. Video tutorials wait for the owner's choice of maker.
- Out of scope here: the voice kasbon card fixes of design 87 V9 (name picked from the kasbon list, overpayment
  warning). The assistant has no kasbon-payment write tool today, so there is no card to fix yet.

## Files

pos-web: `routes/asisten/-voice.ts` (+ test), `routes/asisten/index.tsx` (mic in `toolActions`, banner, note),
`routes/pengaturan/-already.ts` (+ test), `routes/pengaturan/panduan.tsx`. pos-api: `src/assistant/features.ts`
(+ spec), `instructions.ts`. README row and steps 41.9, 41.10.

## Definition of Done

- [test] `-voice.test.ts`: error codes to states, spoken words after typed ones, every state's words.
- [test] `-already.test.ts`: every card's screen is in the navigation with the same permission; cards filtered by
  permission. `features.spec.ts`: same screens as pos-web, part of the instructions.
- [cmd] pos-web `tsc`, `vite build`, `vitest`; pos-api `tsc`, eslint, assistant specs and e2e.
- [qa] Mac browser (Chrome): mic fills the box, refusing the mic shows the line, Panduan shows the cards; a cashier
  sees no Rapor usaha card.
