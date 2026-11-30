# Design 55, part 1: guides that wait, skip and start once (UMK-2154)

Unit: U1 (onboarding). Linear UMK-2154. Design 55 (persona-approved 2026-11-30, "Desain Fase 4").

## Goal

The step-by-step guide never points at nothing, never restarts on every page, never shows over the open-shift card,
and the first sign-in shows one window and one toast.

## Scope of this part

- **Steps without their element are skipped silently** (`shownStep` in `components/guide-rules.ts`): at the start,
  on Lanjut and on Kembali. The count covers only the steps that can be shown ("2 dari 3", never a jump). No step
  left: the guide ends; "? Panduan" with none on the page does nothing (never an empty card).
- **One guide starts by itself per browser session** (`pos.guide.autoStarted` in sessionStorage, plus a ref for a
  browser without it). Progress stays once per person per screen on the server; "? Panduan" replays any guide.
- **A guide starts by itself only once its first step's element is on the page.** The till's first step is the search
  field, which exists only with an open shift, so the till's tour waits until the shift is opened. It also waits
  while any dialog is open (the owner PIN first, then the guide).
- **The progress error dialog has one button, "Tutup"** (persona note: two "Tutup" in the design). The progress is
  loaded again by itself on the browser's `online` event. `ErrorDescription.closeLabel` sets the single button's label
  ("Mengerti" stays the default elsewhere).
- **"Berhasil masuk" shows once** (it showed twice: the landing effect ran twice for one flag). A ref guards it.
- The success toast reads "Panduan selesai" (design 55).

## Not in this part

- The low sheet below 480 px and "Lewati" as a text link under "Lanjut". Both live in `CoachMark` in `packages/ui`
  (the owner's local addition of 2026-11-28); the "packages/ui stays untouched" rule needs the owner's word first.
  Asked on 2026-11-30. Until then the bubble is 262 px tall on 360x640 and never covers its target (measured).
- The owner PIN at first need (feature 40 redesign, pending persona review); no change to the PIN prompt here.

## Definition of Done

- [test] `guide-rules.test.ts`: skipping forward and back, -1 when none is left, one auto start per session, storage
  that throws.
- [cmd] `npm run lint && npm run typecheck`, pos-web vitest, `npm run build -w pos-web`.
- [qa] 360x640 Playwright: one "Berhasil masuk" (was 2), dashboard guide starts, "Panduan selesai" toast, no second
  tour on the next screen, no till tour over the open-shift card (also in a new session), the till tour starts after
  the shift opens, every shown step has an outline, the bubble does not overlap the search field.

## Files

- `apps/pos-web/src/components/guide.tsx`, `components/guide-rules.ts`, `components/guide-rules.test.ts`
- `apps/pos-web/src/components/feedback-host.tsx`, `lib/describe-error.ts`, `routes/index.tsx`
