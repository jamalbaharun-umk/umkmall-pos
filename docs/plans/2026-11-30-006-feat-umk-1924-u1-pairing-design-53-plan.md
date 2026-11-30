# Design 53: Perangkat kasir, one clear path (UMK-2152)

Unit: U1 (onboarding). Linear UMK-2152. Design 53 (persona-approved 2026-11-30, "Desain Fase 4"). This follows the
interim fix of plan 2026-11-30-004 (PR 130).

## Goal

The cashier phone tells the owner exactly where to go, and the owner's screen has one primary way to pair a phone.

## Persona notes applied

- The menu name is "Perangkat kasir" everywhere: the nav entry, the page title, the phone's instruction, the guide.
- The phone keeps the 10-minute countdown (unchanged) and shows one sentence: "Di HP pemilik: buka Pengaturan,
  Perangkat kasir, Pasang perangkat kasir, lalu ketik kode ini." It is built from the same constants as the nav
  entry and the button (`lib/pairing.ts`), so the instruction cannot drift from the screens.
- "Browser" is gone from the screen. The second way is "Pakai komputer ini sebagai kasir", folded under "Lainnya"
  with the line "Hanya untuk komputer yang tidak punya HP kasir."
- A lock answers "Coba lagi dalam N menit" (whole minutes, at least 1): on the owner's wrong codes (429) and on too
  many code requests from the phone's network (429).
- No code is logged anywhere (no new logging is added; the error text never repeats a code).

## Decisions

- The nav entry moves from the Pengguna group to the Pengaturan group. The route stays `/staf/perangkat` (a path
  change would break bookmarks and the guide progress key for no gain). It stays visible in solo-owner mode.
- One primary button, "Pasang perangkat kasir", in the page header. With no device yet it moves into the empty
  state, so the screen never shows the same primary button twice.
- The dialog is titled "Pasang perangkat kasir", the code field "Kode dari HP kasir", the submit "Pasang", the
  success toast "Perangkat kasir terpasang".

## Definition of Done

- [test] `nav.test.ts`: the entry is under Pengaturan, labelled `PAIR_MENU_LABEL`, shown in solo-owner mode.
- [test] `lib/pairing.test.ts`: the phone instruction text; 429 reads "Coba lagi dalam N menit" (30 s is 1 minute,
  301 s is 6), on the owner's side and the phone's side.
- [test] `guides.test.ts` passes with the moved targets.
- [cmd] `npm run lint && npm run typecheck`, pos-web vitest, `npm run build -w pos-web`.
- [qa] 375 px and 1280 px click-through: menu entry, empty state, empty submit validation, pairing a real code
  from an unpaired phone (toast, phone moves on), "Lainnya" form validation, Escape closes the dialog.

## Files

- `apps/pos-web/src/lib/pairing.ts`, `lib/pair-errors.ts`, `lib/pairing.test.ts`, `nav.ts`, `nav.test.ts`, `guides.ts`
- `apps/pos-web/src/routes/kasir/-pairing-screen.tsx`, `routes/staf/perangkat.tsx`, `routes/staf/-pair-dialog.tsx`

## Follow-up: the wait on a refused code request (Mac QA 2026-11-30)

A refused request for a code (429) named no wait, so the dialog said "coba lagi dalam beberapa menit" while the
banner behind it said to check the connection.

- pos-api answers every refused code request with `retryAfter` (seconds) in the body and `Retry-After`: the
  per-minute limit until the next minute (`AddressRateLimiter.retryAfter`), the per-address cap until that address's
  first open code ends, the overall cap until the first open code ends, 60 s after five clashing draws.
- `/kasir/masuk`: the banner of a failed request says the same wait as the dialog on a 429
  (`codeRequestBanner`); "Periksa sambungan" only when the server was not reached.
- [test] `device-pairing.e2e-spec.ts` (the three waits, header equals body; the per-address wait proven red by
  using the overall one), `address-limits.spec.ts`, `pairing.test.ts`.
- [qa] 360x640: the sixth code request from one address shows "Coba lagi dalam 8 menit" in the dialog and the banner.
- Persona review (2026-11-30): the wait showed twice at once (banner and dialog) with "Kode: PAIRING_RATE_LIMITED".
  A 429 now opens no dialog (`codeRequestNeedsDialog`): the banner alone says it, with its "Coba lagi" button. Other
  failures keep the dialog. QA 360x640: one "Coba lagi dalam 10 menit", no dialog, no code.
